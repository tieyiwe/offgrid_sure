/**
 * Routing facade used by the worker and by tests: owns the parsed graph, its spatial index
 * and the router, and turns a pair of coordinates into a finished route.
 */
import { parseGraph, type RoadGraph } from './graph';
import { distance, type LonLat } from './geo';
import { buildGeometry, type RouteStep } from './instructions';
import { Router, WALK_SPEED_MS } from './router';
import { modeAllowsSegment, SegmentIndex, type TravelMode } from './snap';

export interface RouteRequest {
  from: LonLat;
  to: LonLat;
  mode: TravelMode;
  /** Segment ids the user marked as blocked. */
  blocked?: number[];
  /**
   * Refuse ends further than this (metres) from a road of this graph. Used to tell "this state's
   * map doesn't reach that point" (try the neighbouring state) from "the point is off-road".
   */
  maxSnap?: { from?: number; to?: number };
}

/** `other-state`: the trip needs a state that isn't downloaded (no chain of installed states joins the ends). */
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

  /**
   * Possible places to cross into a neighbouring state: points on main roads of this graph that
   * lie inside `other` (the neighbour's bounding box), one per ~3 km cell, best detour first.
   * The caller keeps those the neighbour's own graph also has (both packs include ~5 km of each
   * other along the border, so real crossings exist in both).
   */
  borderCandidates(other: [number, number, number, number], from: LonLat, to: LonLat, mode: TravelMode, limit: number): LonLat[] {
    const g = this.graph;
    const best = new Map<number, { p: LonLat; detour: number }>();
    // Drive: motorway..secondary; walk: anything walkable that isn't a motorway.
    const wanted = (cls: number) => (mode === 'drive' ? cls >= 1 && cls <= 4 : cls !== 1);
    for (let seg = 0; seg < g.segCount; seg++) {
      if (!wanted(g.segClass[seg]) || !modeAllowsSegment(g.segFlags[seg], mode)) continue;
      const n = g.segU[seg];
      const lon = g.nodeLon[n] / 1e6, lat = g.nodeLat[n] / 1e6;
      if (lon < other[0] || lon > other[2] || lat < other[1] || lat > other[3]) continue;
      const p: LonLat = [lon, lat];
      const detour = distance(from, p) + distance(p, to);
      const cell = Math.floor(lon / 0.03) * 100000 + Math.floor(lat / 0.03);
      const cur = best.get(cell);
      if (!cur || detour < cur.detour) best.set(cell, { p, detour });
    }
    return [...best.values()].sort((a, b) => a.detour - b.detour).slice(0, limit).map((c) => c.p);
  }

  /** For each point, whether this graph has a usable road within `maxSnap` metres. */
  covers(points: LonLat[], mode: TravelMode, maxSnap: number): boolean[] {
    const none = new Set<number>();
    return points.map((p) => {
      const s = this.index.nearest(p, mode, none);
      return s !== null && s.offset <= maxSnap;
    });
  }

  route(req: RouteRequest): RouteOutcome {
    const t0 = performance.now();
    const blocked = new Set(req.blocked ?? []);
    const start = this.index.nearest(req.from, req.mode, blocked);
    if (!start || start.offset > (req.maxSnap?.from ?? Infinity)) return { ok: false, error: 'no-road-near-start' };
    const end = this.index.nearest(req.to, req.mode, blocked);
    if (!end || end.offset > (req.maxSnap?.to ?? Infinity)) return { ok: false, error: 'no-road-near-end' };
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
