import { describe, expect, test } from 'vitest';
import { boundedView, measure, project, visibleTime, zoomAround } from '../../src/components/spectro/coordinates';

const extent = { duration: 12, minHz: 20, maxHz: 24000 };

describe('Audio Lab viewport coordinates', () => {
  test.each([
    { zoom: 1, x: 0, px: 0.25, row: 0.25, seconds: 3 },
    { zoom: 2, x: -0.5, px: 0.5, row: 0.5, seconds: 6 },
    { zoom: 4, x: -0.5, px: 0.5, row: 0.75, seconds: 3 },
    { zoom: 8, x: -7, px: 1, row: 1, seconds: 12 },
  ])('maps display fractions to the grid at $zoom×', ({ zoom, x, px, row, seconds }) => {
    const view = { zoom, x };
    const point = { x: px, y: row };
    const logHz = Math.exp(row * Math.log(20) + (1 - row) * Math.log(24000));
    const linearHz = 24000 * (1 - row);
    const linear = { ...extent, minHz: 0 };
    expect(measure(point, view, extent).seconds).toBeCloseTo(seconds, 10);
    expect(measure(point, view, extent).hz).toBeCloseTo(logHz, 8);
    expect(measure(point, view, linear).hz).toBeCloseTo(linearHz, 8);
    expect(project({ seconds, hz: logHz }, view, extent).x).toBeCloseTo(px, 10);
    expect(project({ seconds, hz: logHz }, view, extent).y).toBeCloseTo(row, 10);
    expect(project({ seconds, hz: linearHz }, view, linear).y).toBeCloseTo(row, 10);
  });

  test('maintains the time under a stationary wheel and a moving pinch center', () => {
    const view = { x: -0.25, zoom: 2 };
    expect(zoomAround(view, 4, 0.25)).toEqual({ x: -0.75, zoom: 4 });
    expect(zoomAround(view, 4, 0.25, 0.375)).toEqual({ x: -0.625, zoom: 4 });
  });

  test('limits the interval to the recording and zoom to 1–8×', () => {
    expect(boundedView({ x: -100, zoom: 10 })).toEqual({ x: -7, zoom: 8 });
    expect(boundedView({ x: 2, zoom: 0.5 })).toEqual({ x: 0, zoom: 1 });
    expect(visibleTime({ x: -7, zoom: 8 }, 12)).toEqual([10.5, 12]);
    expect(visibleTime({ x: -0.5, zoom: 2 }, 12)).toEqual([3, 9]);
  });
});
