// Every slot is read on this clock. A render quantum is the only command boundary.
export class TransportCore {
  constructor(rate, post = () => {}) {
    this.rampFrames = Math.max(2, Math.round(rate * 0.005));
    this.reportInterval = Math.ceil(rate / 30);
    this.post = post;
    this.slots = new Map();
    this.active = null;
    this.position = 0;
    this.loop = null;
    this.loopRamp = 0;
    this.volume = 10 ** (-18 / 20);
    this.volumeRamp = 1;
    this.running = false;
    this.envelope = 0;
    this.target = 0;
    this.pendingSeek = null;
    this.rampedStop = null;
    this.fade = null;
    this.pendingSwitch = null;
    this.underruns = 0;
    this.nextReport = 0;
    this.nextQuantum = null;
    this.status = 'idle';
    this.revision = 0;
    // Monotonic count of frames actually rendered (audible envelope) per slot. Seeks and loop wraps move
    // the position, never this count, so a listener's real listening time can be measured from it.
    /** @type {Record<string, number>} */
    this.rendered = {};
  }

  command(message) {
    if (message.revision !== undefined) this.revision = message.revision;
    switch (message.type) {
      case 'load': {
        const { slot, channels, gain } = message;
        this.slots.set(slot, { channels, gain, frames: channels[0].length });
        if (this.active === null) {
          this.active = slot;
          this.status = 'ready';
        }
        break;
      }
      case 'play':
        if (this.active === null) break;
        if (this.position >= this.slots.get(this.active).frames) this.position = this.loop?.start ?? 0;
        this.running = true;
        this.target = this.pendingSeek === null ? 1 : 0;
        this.status = 'playing';
        break;
      case 'pause':
        this.target = 0;
        this.status = this.active === null ? 'idle' : 'paused';
        break;
      case 'stop-ramped':
        this.rampedStop = message.revision;
        this.pendingSeek = null;
        this.target = 0;
        if (!this.running || this.envelope === 0) this.halt();
        break;
      case 'stop':
      case 'interrupt':
        this.halt();
        if (message.type === 'stop') this.position = 0;
        break;
      case 'seek':
        if (this.running && this.envelope > 0) {
          this.pendingSeek = message.frame;
          this.target = 0;
        } else {
          this.position = message.frame;
        }
        break;
      case 'loop':
        this.loop = message.range;
        this.loopRamp = this.loop && message.smooth
          ? Math.min(this.rampFrames - 1, Math.floor((this.loop.end - this.loop.start - 1) / 2))
          : 0;
        break;
      case 'switch':
        if (!this.slots.has(message.slot)) {
          this.underruns++;
          this.post({ type: 'underrun', underruns: this.underruns, frame: this.position });
        } else if (this.fade) {
          this.pendingSwitch = message.slot;
        } else {
          this.beginSwitch(message.slot);
        }
        break;
      case 'volume':
        this.volume = message.gain;
        if (message.ramp) this.volumeRamp = 0;
        else if (this.volume === 0) this.volumeRamp = 1;
        break;
    }
  }

  halt() {
    this.running = false;
    this.envelope = 0;
    this.target = 0;
    if (this.pendingSeek !== null) this.position = this.pendingSeek;
    this.pendingSeek = null;
    this.fade = null;
    if (this.pendingSwitch !== null) this.active = this.pendingSwitch;
    this.pendingSwitch = null;
    this.status = this.active === null ? 'idle' : 'paused';
    if (this.rampedStop !== null) {
      this.position = 0;
      this.post({ type: 'stopped', revision: this.rampedStop });
      this.rampedStop = null;
    }
  }

  beginSwitch(slot) {
    if (slot === this.active) return;
    if (this.running && this.envelope > 0) {
      const fromFrames = this.slots.get(this.active).frames;
      const toFrames = this.slots.get(slot).frames;
      const remaining = !this.loop && fromFrames === toFrames ? toFrames - this.position : this.rampFrames;
      this.fade = { from: this.active, index: 0, length: Math.max(1, Math.min(this.rampFrames, remaining)) };
    }
    this.active = slot;
  }

  render(channels, startFrame) {
    const size = channels[0]?.length ?? 0;
    if (this.running && this.nextQuantum !== null && startFrame !== this.nextQuantum) {
      this.underruns++;
      this.post({
        type: 'late', underruns: this.underruns, frame: this.position,
        missedFrames: Math.max(0, startFrame - this.nextQuantum),
      });
    }
    this.nextQuantum = startFrame + size;
    let underrun = false;
    for (let i = 0; i < size; i++) {
      if (this.running) {
        if (this.loop && (this.position < this.loop.start || this.position >= this.loop.end)) {
          this.position = this.loop.start;
        }
        const active = this.slots.get(this.active);
        const sharedEnd = !this.fade || active.frames === this.slots.get(this.fade.from).frames;
        if (!this.loop && sharedEnd && this.pendingSeek === null && this.position >= active.frames) this.halt();
      }
      if (!this.running) {
        for (const output of channels) output[i] = 0;
        continue;
      }

      const active = this.slots.get(this.active);
      const fade = this.fade;
      let from;
      let a = 0;
      let b = active.gain;
      if (fade) {
        from = this.slots.get(fade.from);
        // ADR-004: linear, amplitude-complementary crossfade (g_out + g_in = 1).
        // Equal-power (cos/sin) would add +3.01 dB mid-fade for correlated,
        // aligned candidates — an identity cue in formal ABX.
        const w = fade.index / Math.max(1, fade.length - 1);
        a = (1 - w) * from.gain;
        b *= w;
      }
      const frame = this.position;
      if (this.envelope > 0 && this.volume > 0 && this.volumeRamp > 0) this.rendered[this.active] = (this.rendered[this.active] ?? 0) + 1;
      const fadingIntoEnd = !this.loop && !fade && this.pendingSeek !== null;
      if ((!fadingIntoEnd && b !== 0 && frame >= active.frames) || (from && a !== 0 && frame >= from.frames)) {
        underrun = true;
      }
      const boundaryGain = this.loopRamp
        ? Math.min(1, (frame - this.loop.start) / this.loopRamp, (this.loop.end - 1 - frame) / this.loopRamp)
        : 1;
      const volume = this.volume * this.volumeRamp * this.envelope * boundaryGain;
      for (let c = 0; c < channels.length; c++) {
        if (volume === 0) { channels[c][i] = 0; continue; }
        const mixed = b * (active.channels[c]?.[frame] ?? 0) + (from ? a * (from.channels[c]?.[frame] ?? 0) : 0);
        const value = Math.fround(volume * mixed);
        channels[c][i] = Number.isFinite(value) && Math.abs(value) >= 2 ** -126 ? value : 0;
      }

      this.position++;
      if (this.loop && this.position === this.loop.end) this.position = this.loop.start;
      if (fade && ++fade.index === fade.length) {
        this.fade = null;
        if (this.pendingSwitch !== null) {
          this.beginSwitch(this.pendingSwitch);
          this.pendingSwitch = null;
        }
      }
      const step = 1 / (this.rampFrames - 1);
      this.volumeRamp = Math.min(1, this.volumeRamp + step);
      if (this.envelope < this.target) this.envelope = Math.min(this.target, this.envelope + step);
      else if (this.envelope > this.target) this.envelope = Math.max(this.target, this.envelope - step);
      if (this.target === 0 && this.envelope < 1e-12) {
        this.envelope = 0;
        if (this.pendingSeek !== null) {
          this.position = this.pendingSeek;
          this.pendingSeek = null;
        }
        if (this.status === 'playing' && this.rampedStop === null) this.target = 1;
        else this.halt();
      }
    }
    if (underrun) {
      this.underruns++;
      this.post({ type: 'underrun', underruns: this.underruns, frame: this.position });
    }
    if (this.nextQuantum >= this.nextReport) {
      this.nextReport = this.nextQuantum + this.reportInterval;
      this.post({
        type: 'state', status: this.status, activeSlot: this.active,
        positionFrames: this.position, revision: this.revision, rendered: { ...this.rendered },
      });
    }
  }
}
