import { TransportCore } from './transport-core.js';

class TransportProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.transport = new TransportCore(sampleRate, (message) => this.port.postMessage(message));
    this.port.onmessage = ({ data }) => this.transport.command(data);
  }

  process(_inputs, outputs) {
    this.transport.render(outputs[0], currentFrame);
    return true;
  }
}

registerProcessor('labsound-transport', TransportProcessor);
