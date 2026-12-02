import { describe, expect, test } from 'vitest';
import { boundedView, measure, project, zoomAround } from '../../src/pages/dev/uisdk/_prototype/coordinates';

const surface = { width: 800, height: 400, duration: 12, nyquist: 24000 };

describe('prototype viewport scientific coordinates', () => {
  test.each([
    { zoom: 1, x: 0, y: 0, pixel: { x: 200, y: 100 }, time: 3, verticalFraction: 3 / 4 },
    { zoom: 2, x: -400, y: -200, pixel: { x: 400, y: 200 }, time: 6, verticalFraction: 1 / 2 },
    { zoom: 4, x: -400, y: -800, pixel: { x: 400, y: 400 }, time: 3, verticalFraction: 1 / 4 },
    { zoom: 8, x: -5600, y: -2800, pixel: { x: 800, y: 400 }, time: 12, verticalFraction: 0 },
  ])('maps a pixel at zoom $zoom on both scales', ({ zoom, x, y, pixel, time, verticalFraction }) => {
    const log = { ...surface, log: true };
    const linear = { ...surface, log: false };
    const view = { zoom, x, y };
    const logHz = Math.exp((1 - verticalFraction) * Math.log(20) + verticalFraction * Math.log(24000));
    const linearHz = 24000 * verticalFraction;
    expect(measure(pixel, view, log).seconds).toBeCloseTo(time, 10);
    expect(measure(pixel, view, log).hz).toBeCloseTo(logHz, 8);
    expect(measure(pixel, view, linear).hz).toBeCloseTo(linearHz, 8);
    expect(project({ seconds: time, hz: logHz }, view, log).x).toBeCloseTo(pixel.x, 8);
    expect(project({ seconds: time, hz: logHz }, view, log).y).toBeCloseTo(pixel.y, 8);
    expect(project({ seconds: time, hz: linearHz }, view, linear).y).toBeCloseTo(pixel.y, 8);
  });

  test('keeps the same science coordinates when a pinch midpoint moves', () => {
    expect(zoomAround({ x: -200, y: -100, zoom: 2 }, 4, { x: 200, y: 100 }, { x: 300, y: 150 }))
      .toEqual({ x: -500, y: -250, zoom: 4 });
    expect(boundedView({ x: -10000, y: 30, zoom: 10 }, 800, 400)).toEqual({ x: -5600, y: 0, zoom: 8 });
  });
});
