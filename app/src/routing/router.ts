/**
 * On-device shortest-path router: A* over the compact road graph.
 *
 * - Costs are travel time in seconds (drive: segment speed, walk: constant pace).
 * - Start and end points sit part-way along a segment (see snap.ts), so the search starts from
 *   both ends of the start segment and finishes at either end of the target segment.
 * - Blocked segments (user-marked roads) are skipped in both directions.
 * Scratch arrays are reused across queries with a generation stamp, so a query allocates
 * almost nothing even on a state-sized graph.
 */
import { EDGE_REVERSED, type RoadGraph, SEG_CAR_BWD, SEG_CAR_FWD, SEG_FOOT } from './graph';
import type { Snap, TravelMode } from './snap';

export const WALK_SPEED_MS = 1.35; // ~4.9 km/h
const MAX_DRIVE_SPEED_MS = 130 / 3.6;

export interface PathLeg {
  seg: number;
  /** True when travelled from segV to segU. */
  reversed: boolean;
  /** Metres along the segment (from segU) where this leg starts and ends. */
  from: number;
  to: number;
}

export interface RouteResult {
  legs: PathLeg[];
  /** Seconds. */
  duration: number;
  /** Metres along the road network (excludes the off-road hop to the snapped points). */
  distance: number;
  /** Nodes settled, for benchmarking. */
  settled: number;
}

/** Binary min-heap of node ids keyed by a Float64 priority. Allows duplicate entries (lazy delete). */
class MinHeap {
  private ids = new Uint32Array(1024);
  private keys = new Float64Array(1024);
  size = 0;

  push(id: number, key: number): void {
    if (this.size === this.ids.length) {
      const ids = new Uint32Array(this.size * 2);
      ids.set(this.ids);
      const keys = new Float64Array(this.size * 2);
      keys.set(this.keys);
      this.ids = ids;
      this.keys = keys;
    }
    let i = this.size++;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.keys[p] <= key) break;
      this.ids[i] = this.ids[p];
      this.keys[i] = this.keys[p];
      i = p;
    }
    this.ids[i] = id;
    this.keys[i] = key;
  }

  peekKey(): number {
    return this.keys[0];
  }

  pop(): number {
    const top = this.ids[0];
    const lastId = this.ids[--this.size];
    const lastKey = this.keys[this.size];
    let i = 0;
    for (;;) {
      const l = 2 * i + 1;
      if (l >= this.size) break;
      const r = l + 1;
      const c = r < this.size && this.keys[r] < this.keys[l] ? r : l;
      if (this.keys[c] >= lastKey) break;
      this.ids[i] = this.ids[c];
      this.keys[i] = this.keys[c];
      i = c;
    }
    this.ids[i] = lastId;
    this.keys[i] = lastKey;
    return top;
  }

  clear(): void {
    this.size = 0;
  }
}

export class Router {
  private readonly cost: Float64Array;
  private readonly stamp: Uint32Array;
  private readonly prevEdge: Int32Array;
  private readonly done: Uint32Array;
  private generation = 0;
  private readonly heap = new MinHeap();

  constructor(private readonly g: RoadGraph) {
    this.cost = new Float64Array(g.nodeCount);
    this.stamp = new Uint32Array(g.nodeCount);
    this.prevEdge = new Int32Array(g.nodeCount);
    this.done = new Uint32Array(g.nodeCount);
  }

  /** Speed in m/s on a segment for the mode. */
  private speed(seg: number, mode: TravelMode): number {
    return mode === 'walk' ? WALK_SPEED_MS : this.g.segSpeed[seg] / 3.6;
  }

  /** May the mode travel along seg in the given direction? */
  private allowed(seg: number, reversed: boolean, mode: TravelMode, blocked: ReadonlySet<number>): boolean {
    if (blocked.has(seg)) return false;
    const f = this.g.segFlags[seg];
    if (mode === 'walk') return (f & SEG_FOOT) !== 0;
    return (f & (reversed ? SEG_CAR_BWD : SEG_CAR_FWD)) !== 0;
  }

  route(from: Snap, to: Snap, mode: TravelMode, blocked: ReadonlySet<number> = new Set()): RouteResult | null {
    const g = this.g;
    const gen = ++this.generation;
    const heap = this.heap;
    heap.clear();
    const maxSpeed = mode === 'walk' ? WALK_SPEED_MS : MAX_DRIVE_SPEED_MS;
    const tLon = to.point[0], tLat = to.point[1];
    const cosLat = Math.cos((tLat * Math.PI) / 180);
    // Fast admissible heuristic: equirectangular distance shrunk by 0.5% (always <= true distance
    // at this scale) divided by the top speed.
    const heuristic = (n: number) => {
      const dx = (g.nodeLon[n] / 1e6 - tLon) * cosLat;
      const dy = g.nodeLat[n] / 1e6 - tLat;
      return (Math.sqrt(dx * dx + dy * dy) * 111_195 * 0.995) / maxSpeed;
    };
    const relax = (node: number, cost: number, edge: number) => {
      if (this.stamp[node] !== gen || cost < this.cost[node]) {
        this.stamp[node] = gen;
        this.cost[node] = cost;
        this.prevEdge[node] = edge;
        heap.push(node, cost + heuristic(node));
      }
    };

    const sSeg = from.seg, sLen = g.segLength[sSeg];
    // Edge id -1/-2 mark "reached directly from the start point" towards segV / segU.
    if (this.allowed(sSeg, false, mode, blocked)) relax(g.segV[sSeg], (sLen - from.along) / this.speed(sSeg, mode), -1);
    if (this.allowed(sSeg, true, mode, blocked)) relax(g.segU[sSeg], from.along / this.speed(sSeg, mode), -2);

    // Ways to finish: arrive at segU and travel forward to the point, or at segV and travel back.
    const tSeg = to.seg, tLen = g.segLength[tSeg];
    const finishFromU = this.allowed(tSeg, false, mode, blocked) ? to.along / this.speed(tSeg, mode) : Infinity;
    const finishFromV = this.allowed(tSeg, true, mode, blocked) ? (tLen - to.along) / this.speed(tSeg, mode) : Infinity;

    let best = Infinity;
    let bestEnd = -1; // node we finished from, or -1 for a same-segment direct route
    let bestFinishReversed = false;
    if (sSeg === tSeg) {
      const forward = to.along >= from.along;
      if (this.allowed(sSeg, !forward, mode, blocked)) best = Math.abs(to.along - from.along) / this.speed(sSeg, mode);
    }

    let settled = 0;
    while (heap.size > 0) {
      if (heap.peekKey() >= best) break;
      const u = heap.pop();
      if (this.done[u] === gen) continue;
      this.done[u] = gen;
      settled++;
      const cu = this.cost[u];
      if (u === g.segU[tSeg] && cu + finishFromU < best) {
        best = cu + finishFromU;
        bestEnd = u;
        bestFinishReversed = false;
      }
      if (u === g.segV[tSeg] && cu + finishFromV < best) {
        best = cu + finishFromV;
        bestEnd = u;
        bestFinishReversed = true;
      }
      for (let e = g.firstEdge[u]; e < g.firstEdge[u + 1]; e++) {
        const ref = g.edgeSeg[e];
        const seg = ref & 0x7fffffff;
        const reversed = (ref & EDGE_REVERSED) !== 0;
        if (!this.allowed(seg, reversed, mode, blocked)) continue;
        const v = g.edgeTarget[e];
        if (this.done[v] === gen) continue;
        relax(v, cu + g.segLength[seg] / this.speed(seg, mode), e);
      }
    }
    if (best === Infinity) return null;

    const legs: PathLeg[] = [];
    if (bestEnd === -1) {
      legs.push({ seg: sSeg, reversed: to.along < from.along, from: from.along, to: to.along });
    } else {
      legs.push(bestFinishReversed
        ? { seg: tSeg, reversed: true, from: tLen, to: to.along }
        : { seg: tSeg, reversed: false, from: 0, to: to.along });
      let node = bestEnd;
      for (;;) {
        const e = this.prevEdge[node];
        if (e === -1) {
          legs.push({ seg: sSeg, reversed: false, from: from.along, to: sLen });
          break;
        }
        if (e === -2) {
          legs.push({ seg: sSeg, reversed: true, from: from.along, to: 0 });
          break;
        }
        const ref = g.edgeSeg[e];
        const seg = ref & 0x7fffffff;
        const reversed = (ref & EDGE_REVERSED) !== 0;
        legs.push({ seg, reversed, from: reversed ? g.segLength[seg] : 0, to: reversed ? 0 : g.segLength[seg] });
        node = reversed ? g.segV[seg] : g.segU[seg];
      }
      legs.reverse();
    }
    const nonEmpty = legs.filter((l) => Math.abs(l.to - l.from) > 0.01 || legs.length === 1);
    const distance = nonEmpty.reduce((sum, l) => sum + Math.abs(l.to - l.from), 0);
    return { legs: nonEmpty, duration: best, distance, settled };
  }
}
