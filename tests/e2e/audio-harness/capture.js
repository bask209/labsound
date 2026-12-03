class Capture extends AudioWorkletProcessor {
  position = 0;
  samples = [new Float32Array(1024), new Float32Array(1024)];
  process(inputs, outputs) {
    const input = inputs[0];
    const output = outputs[0];
    for (let c = 0; c < output.length; c++) {
      if (input[c]) {
        output[c].set(input[c]);
        this.samples[c].set(input[c], this.position);
      } else {
        this.samples[c].fill(0, this.position, this.position + output[c].length);
      }
    }
    this.position += output[0].length;
    if (this.position === this.samples[0].length) {
      this.port.postMessage(this.samples, this.samples.map((channel) => channel.buffer));
      this.samples = [new Float32Array(1024), new Float32Array(1024)];
      this.position = 0;
    }
    return true;
  }
}
registerProcessor('phase3-capture', Capture);
