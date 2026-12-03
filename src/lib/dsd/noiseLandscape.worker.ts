import { DSD_ORDERS, measureNoiseShape } from './noiseLandscape';

self.onmessage = () => {
  try {
    const rows = DSD_ORDERS.map((order) => {
      const result = measureNoiseShape(order);
      self.postMessage({ completed: order });
      return result;
    });
    const frequency = rows[0].frequency;
    const levels = rows.map((row) => row.levels);
    self.postMessage({ result: { frequency, levels } }, { transfer: [frequency.buffer, ...levels.map((line) => line.buffer)] });
  } catch {
    self.postMessage({ error: true });
  }
};
