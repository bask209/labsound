import { describe, expect, it } from 'vitest';
import { DSD_ORDERS, DSD_RATE, measureNoiseShape } from '../../src/lib/dsd/noiseLandscape';

describe('measured DSD noise landscape', () => {
  for (const order of DSD_ORDERS) {
    it(`follows the order-${order} transfer-function slope across one decade`, () => {
      const { frequency, levels } = measureNoiseShape(order);
      // Compare two bands one decade apart. Closed-form NTF slopes use
      // |(1−z⁻¹)/(1−r z⁻¹)|^n, evaluated at the actual centers of the bands.
      const pole = [0, 0, 0.75, 0.82, 0.85, 0.88][order];
      function mean(lo: number, hi: number) {
        let observed = 0, expected = 0, count = 0;
        frequency.forEach((hz, i) => {
          if (hz < lo || hz > hi) return;
          const numerator = 2 - 2 * Math.cos(2 * Math.PI * hz / DSD_RATE);
          const denominator = (1 - pole) ** 2 + pole * numerator;
          observed += levels[i];
          expected += 10 * order * Math.log10(numerator / denominator);
          count++;
        });
        expect(count).toBeGreaterThanOrEqual(5);
        return { measured: observed / count, analytical: expected / count };
      }
      const low = mean(2200, 4400), high = mean(22000, 44000);
      const theoretical = high.analytical - low.analytical;
      const measured = high.measured - low.measured;
      // Tolerances account for periodogram variance and the frequency bins in each log band.
      expect(Math.abs(theoretical - 20 * order)).toBeLessThan(8);
      expect(Math.abs(measured - theoretical)).toBeLessThan(5);
    });
  }
});
