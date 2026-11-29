/**
 * Routing facade used by the worker and by tests: owns the parsed graph, its spatial index
 * and the router, and turns a pair of coordinates into a finished route.
 */
import { parseGraph, type RoadGraph } from './graph';
import type { LonLat } from './geo';
import { buildGeometry, type RouteStep } from './instructions';
import { Router, WALK_SPEED_MS } from './router';
import { SegmentIndex, type TravelMode } from './snap';

export interface RouteRequest {
  from: LonLat;
  to: LonLat;
  mode: TravelMode;
  /** Segment ids the user marked as blocked. */
  blocked?: number[];
}

/** `other-state`: the trip leaves the installed states' coverage (cross-state routing comes later). */
export type RouteError = 'no-road-near-start' | 'no-road-near-end' | 'no-route' | 'other-state';

export interface RouteResponse {
  ok: true;
  coordinates: LonLat[];
  steps: RouteStep[];
  distance: number; // metres, including the walk/drive to and from the road
  duration: number; // seconds
  computeMs: number;
  settled: number;
}

export type RouteOutcome = RouteResponse | { ok: false; error: RouteError };

export class RoutingEngine {
  readonly graph: RoadGraph;
  private readonly index: SegmentIndex;
  private readonly router: Router;

  constructor(buffer: ArrayBuffer) {
    this.graph = parseGraph(buffer);
    this.index = new SegmentIndex(this.graph);
    this.router = new Router(this.graph);
  }

  stats() {
    return { nodes: this.graph.nodeCount, segments: this.graph.segCount };
  }

  route(req: RouteRequest): RouteOutcome {
    const t0 = performance.now();
    const blocked = new Set(req.blocked ?? []);
    const start = this.index.nearest(req.from, req.mode, blocked);
    if (!start) return { ok: false, error: 'no-road-near-start' };
    const end = this.index.nearest(req.to, req.mode, blocked);
    if (!end) return { ok: false, error: 'no-road-near-end' };
    const result = this.router.route(start, end, req.mode, blocked);
    if (!result) return { ok: false, error: 'no-route' };
    const geometry = buildGeometry(this.graph, result, start.point, end.point);
    // The hop between the true points and the road is walked (or a driveway), so count it at walking pace.
    const offRoad = start.offset + end.offset;
    return {
      ok: true,
      coordinates: [req.from, ...geometry.coordinates, req.to],
      steps: geometry.steps,
      distance: result.distance + offRoad,
      duration: result.duration + offRoad / WALK_SPEED_MS,
      computeMs: performance.now() - t0,
      settled: result.settled,
    };
  }
}
