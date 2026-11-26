import { beforeAll, describe, expect, it } from 'vitest';
import { fixtureGraph, gridPoint } from '../../tests/fixturePack';
import { RoutingEngine, type RouteResponse } from './engine';
import { distance } from './geo';

let engine: RoutingEngine;
beforeAll(() => {
  engine = new RoutingEngine(fixtureGraph());
});

const ok = (r: ReturnType<RoutingEngine['route']>): RouteResponse => {
  if (!r.ok) throw new Error(`expected a route, got ${r.error}`);
  return r;
};

/** The grid block: ~111 m north-south, ~86 m east-west at 39°N. */
const NS = 111.2;
const EW = distance(gridPoint(0, 0), gridPoint(0, 1));

describe('RoutingEngine (graph built by the Python pipeline)', () => {
  it('parses the fixture graph', () => {
    expect(engine.stats()).toEqual({ nodes: 9, segments: 12 });
  });

  it('drives with the flow on a one-way street', () => {
    const r = ok(engine.route({ from: gridPoint(1, 0), to: gridPoint(1, 2), mode: 'drive' }));
    expect(r.distance).toBeCloseTo(2 * EW, 0);
    expect(r.steps[0]).toMatchObject({ maneuver: 'depart', name: 'Second Street' });
  });

  it('refuses to drive against a one-way street and detours', () => {
    const r = ok(engine.route({ from: gridPoint(1, 2), to: gridPoint(1, 0), mode: 'drive' }));
    // Around the block: up/down East Avenue, along Main or Third, back along West Avenue.
    expect(r.distance).toBeCloseTo(2 * EW + 2 * NS, -1);
  });

  it('walks against a one-way street', () => {
    const r = ok(engine.route({ from: gridPoint(1, 2), to: gridPoint(1, 0), mode: 'walk' }));
    expect(r.distance).toBeCloseTo(2 * EW, 0);
  });

  it('uses footpaths only when walking', () => {
    const walk = ok(engine.route({ from: gridPoint(0, 1), to: gridPoint(2, 1), mode: 'walk' }));
    expect(walk.distance).toBeCloseTo(2 * NS, -1);
    expect(walk.steps.some((s) => s.name === 'Park Path')).toBe(true);
    const drive = ok(engine.route({ from: gridPoint(0, 1), to: gridPoint(2, 1), mode: 'drive' }));
    expect(drive.distance).toBeGreaterThan(2 * NS + EW);
    expect(drive.steps.some((s) => s.name === 'Park Path')).toBe(false);
  });

  it('avoids roads the user marked blocked', () => {
    const direct = ok(engine.route({ from: gridPoint(0, 0), to: gridPoint(0, 2), mode: 'drive' }));
    const mainSegs = [...Array(engine.graph.segCount).keys()].filter((s) => engine.graph.names[engine.graph.segName[s]] === 'Main Street');
    expect(mainSegs).toHaveLength(2);
    const detour = ok(engine.route({ from: gridPoint(0, 0), to: gridPoint(0, 2), mode: 'drive', blocked: mainSegs }));
    expect(detour.distance).toBeGreaterThan(direct.distance + 2 * NS - 1);
    expect(detour.steps.some((s) => s.name === 'Main Street')).toBe(false);
  });

  it('starts and ends part-way along a road', () => {
    const from: [number, number] = [-75.99950, 39.00002]; // middle of Main St block 1, ~2 m off the road
    const to: [number, number] = [-75.99850, 39.00002];
    const r = ok(engine.route({ from, to, mode: 'drive' }));
    expect(r.distance).toBeCloseTo(EW + 4, -1);
  });

  it('produces the correct turn direction', () => {
    const r = ok(engine.route({ from: gridPoint(0, 0), to: gridPoint(2, 2), mode: 'drive' }));
    // Either east on Main then north (left) on East Ave, or north on West Ave then east (right) on Third.
    const turn = r.steps.find((s) => s.maneuver === 'turn');
    expect(turn).toBeDefined();
    expect(turn!.name === 'East Avenue' ? 'left' : 'right').toBe(turn!.modifier);
    expect(r.steps.at(-1)?.maneuver).toBe('arrive');
    // Step distances add up to the network distance.
    const sum = r.steps.reduce((s, x) => s + x.distance, 0);
    expect(sum).toBeCloseTo(r.distance, -1);
  });

  it('reports when there is no road nearby', () => {
    const r = engine.route({ from: [-70, 39], to: gridPoint(0, 0), mode: 'drive' });
    expect(r).toEqual({ ok: false, error: 'no-road-near-start' });
  });
});
