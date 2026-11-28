import { describe, expect, it } from 'vitest';
import type { LonLat } from '../routing/geo';
import type { RouteStep } from '../routing/instructions';
import { indexRoute, locate } from './progress';

// An L-shaped route: ~1 km east along 39°N, then ~1 km north.
const corner: LonLat = [-76 + 0.01157, 39];
const coords: LonLat[] = [[-76, 39], corner, [corner[0], 39.009]];
const steps: RouteStep[] = [
  { maneuver: 'depart', modifier: 'straight', name: 'East St', distance: 1000, location: coords[0] },
  { maneuver: 'turn', modifier: 'left', name: 'North Ave', distance: 1000, location: corner },
  { maneuver: 'arrive', modifier: 'straight', name: '', distance: 0, location: coords[2] },
];
const index = indexRoute(coords, steps);

describe('route progress', () => {
  it('indexes step positions along the route', () => {
    expect(index.total).toBeGreaterThan(1990);
    expect(index.stepAt[1]).toBeCloseTo(index.cum[1], 0);
    expect(index.stepAt[2]).toBe(index.total);
  });

  it('reports distance to the next turn and remaining distance', () => {
    const p = locate(index, [-76 + 0.0058, 39.00005]); // halfway along the first leg, ~5 m off the line
    expect(p.offRoute).toBeLessThan(10);
    expect(p.nextStep).toBe(1);
    expect(p.toNext).toBeGreaterThan(450);
    expect(p.toNext).toBeLessThan(550);
    expect(p.remaining).toBeCloseTo(index.total - p.along, 5);
    expect(Math.round(p.routeBearing)).toBe(90);
  });

  it('moves on to the arrival step after the turn', () => {
    const p = locate(index, [corner[0], 39.004], index.cum[1]);
    expect(p.nextStep).toBe(2);
    expect(Math.round(p.routeBearing)).toBe(0);
  });

  it('detects leaving the route', () => {
    const p = locate(index, [-76.005, 39.003]);
    expect(p.offRoute).toBeGreaterThan(200);
  });
});
