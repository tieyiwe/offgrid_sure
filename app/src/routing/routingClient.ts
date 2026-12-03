/**
 * Main-thread routing. A trip inside one state uses that state's road graph. A trip across
 * state lines is joined from several states:
 *
 *   1. Find a chain of downloaded states from start to end (neighbours = bounding boxes touch).
 *   2. For each border, take crossing candidates on main roads of the current state that the
 *      next state's graph also has (each pack includes ~5 km of its neighbours, so the same
 *      roads exist in both near the line).
 *   3. Route to the best crossing in the current state, then on in the next one, and join the
 *      legs into one route with an "Entering <state>" step at the line.
 *
 * Graphs load into the worker on demand; memory is capped for 2-3 GB phones (least recently
 * used graph is dropped first), so a long trip loads states one after another.
 */
import { client } from '../lib/rpc';
import { bboxContains, rankByPoint } from '../pack/manifest';
import { type Region, useApp } from '../store/appStore';
import type { RouteOutcome, RouteRequest, RouteResponse } from './engine';
import { distance, type LonLat } from './geo';
import type { handlers } from './routing.worker';
import RoutingWorker from './routing.worker?worker';

/** Road graphs kept in memory at once (Virginia and Pennsylvania are ~170 MB each). */
const MAX_GRAPH_BYTES = 200e6;
const loaded: { key: string; bytes: number }[] = []; // least recently used first
// A routing worker that dies is replaced; its graphs are gone, so they load again on the next route.
const call = client<typeof handlers>(() => new RoutingWorker(), { onRestart: () => { loaded.length = 0; } });

/** A point counts as "on this state's map" when a road is this close (metres). */
const ON_MAP = 1500;
/** A crossing must be on the same road in both states' graphs (metres). */
const SAME_ROAD = 40;
/** Crossing candidates checked per border. */
const CANDIDATES = 60;
/** Crossings fully routed per border (the best few by straight-line detour). */
const TRIED = 5;
/** Longest chain of states joined for one trip. */
const MAX_STATES = 6;

async function ensureGraph(region: Region): Promise<void> {
  const i = loaded.findIndex((g) => g.key === region.key);
  if (i >= 0) {
    loaded.push(...loaded.splice(i, 1));
    return;
  }
  // Free memory first (least recently used), then load; the graph needed now always loads.
  while (loaded.length && loaded.reduce((s, g) => s + g.bytes, 0) + region.graph.size > MAX_GRAPH_BYTES) {
    await call('unload', loaded.shift()!.key);
  }
  const buffer = await region.graph.arrayBuffer();
  await call('load', { key: region.key, buffer }, [buffer]);
  loaded.push({ key: region.key, bytes: region.graph.size });
}

const area = (r: Region) => (r.manifest.bbox[2] - r.manifest.bbox[0]) * (r.manifest.bbox[3] - r.manifest.bbox[1]);
const touches = (a: Region, b: Region) => {
  const [aw, as, ae, an] = a.manifest.bbox;
  const [bw, bs, be, bn] = b.manifest.bbox;
  return aw <= be && bw <= ae && as <= bn && bs <= an;
};

async function routeIn(r: Region, req: RouteRequest): Promise<RouteOutcome> {
  await ensureGraph(r);
  return call('route', { ...req, region: r.key });
}

/** The state (best guess first, see rankByPoint) whose graph has a road near `p`; stops at the first, as each check may load a graph. */
async function statesAt(regions: Region[], p: LonLat, req: RouteRequest): Promise<Region[]> {
  const out: Region[] = [];
  for (const r of rankByPoint(regions, (x) => x.manifest, p[0], p[1])) {
    await ensureGraph(r);
    const [ok] = await call('covers', { region: r.key, points: [p], mode: req.mode, maxSnap: ON_MAP });
    if (ok) {
      out.push(r);
      break;
    }
  }
  return out;
}

/** Fewest-states chain from any of `starts` to any of `ends` (breadth-first over touching boxes). */
function chain(regions: Region[], starts: Region[], ends: Region[]): Region[] | null {
  const prev = new Map<Region, Region | null>(starts.map((s) => [s, null]));
  let frontier = [...starts];
  for (let depth = 1; frontier.length && depth <= MAX_STATES; depth++) {
    for (const r of frontier) {
      if (ends.includes(r)) {
        const path = [r];
        for (let p = prev.get(r); p; p = prev.get(p)) path.unshift(p);
        return path;
      }
    }
    const next: Region[] = [];
    for (const r of frontier) {
      for (const n of regions) {
        if (!prev.has(n) && touches(r, n)) {
          prev.set(n, r);
          next.push(n);
        }
      }
    }
    frontier = next;
  }
  return null;
}

/** Joins two legs; the second one starts with "Entering <state>". */
function join(a: RouteResponse, b: RouteResponse, state: string): RouteResponse {
  const steps = a.steps.filter((s) => s.maneuver !== 'arrive');
  const [first, ...rest] = b.steps;
  if (first) steps.push({ ...first, maneuver: 'border', modifier: 'straight', region: state });
  steps.push(...rest);
  return {
    ok: true,
    coordinates: [...a.coordinates, ...b.coordinates.slice(1)],
    steps,
    distance: a.distance + b.distance,
    duration: a.duration + b.duration,
    computeMs: a.computeMs + b.computeMs,
    settled: a.settled + b.settled,
  };
}

/** Rough seconds for the rest of the trip, to compare crossings before the last border. */
const estimate = (p: LonLat, to: LonLat, req: RouteRequest) => distance(p, to) * 1.3 / (req.mode === 'drive' ? 22 : 1.35);

/**
 * Routes across a chain of states: at each border picks the crossing with the best time
 * (exact for the last border, estimated for earlier ones) and joins the legs.
 */
async function routeAcross(path: Region[], req: RouteRequest): Promise<RouteOutcome> {
  let from = req.from;
  let sofar: RouteResponse | null = null;
  for (let i = 0; i < path.length - 1; i++) {
    const [here, next] = [path[i], path[i + 1]];
    const last = i === path.length - 2;
    await ensureGraph(here);
    const candidates = await call('borderCandidates', { region: here.key, other: next.manifest.bbox, from, to: req.to, mode: req.mode, limit: CANDIDATES });
    await ensureGraph(next);
    const shared = await call('covers', { region: next.key, points: candidates, mode: req.mode, maxSnap: SAME_ROAD });
    const crossings = candidates.filter((_, j) => shared[j]).slice(0, TRIED);
    if (crossings.length === 0) return { ok: false, error: 'other-state' };

    // Onward legs first (the last border only), so each graph loads once per border.
    const onward = new Map<LonLat, RouteResponse>();
    if (last) {
      for (const c of crossings) {
        const r = await routeIn(next, { ...req, from: c, maxSnap: { from: SAME_ROAD, to: ON_MAP } });
        if (r.ok) onward.set(c, r);
      }
    }
    let best: { c: LonLat; leg: RouteResponse; cost: number } | null = null;
    for (const c of crossings) {
      if (last && !onward.has(c)) continue;
      const leg = await routeIn(here, { ...req, from, to: c, maxSnap: { from: i === 0 ? ON_MAP : SAME_ROAD, to: SAME_ROAD } });
      if (!leg.ok) continue;
      const cost = leg.duration + (last ? onward.get(c)!.duration : estimate(c, req.to, req));
      if (!best || cost < best.cost) best = { c, leg, cost };
    }
    if (!best) return { ok: false, error: 'no-route' };
    sofar = sofar ? join(sofar, best.leg, here.manifest.name) : best.leg;
    if (last) return join(sofar, onward.get(best.c)!, next.manifest.name);
    from = best.c;
  }
  return { ok: false, error: 'no-route' };
}

/**
 * One routing job at a time. route() loads and evicts graphs as it goes, so two overlapping
 * calls (a reroute while Prep Mode builds ready routes, a mode switch mid-calculation) could
 * both load the same ~170 MB graph (double memory on 2-3 GB phones, duplicate `loaded`
 * entries), or one could unload the graph the other is in the middle of using
 * ("Routing graph not loaded").
 */
let queue: Promise<unknown> = Promise.resolve();
function exclusive<T>(job: () => Promise<T>): Promise<T> {
  const run = queue.then(job, job);
  queue = run.catch(() => undefined);
  return run;
}

export const routing = {
  route(req: RouteRequest): Promise<RouteOutcome> {
    return exclusive(() => routeNow(req));
  },

  /** Drops a graph from memory (e.g. after its state was updated or deleted). */
  forget(key: string): Promise<void> {
    return exclusive(async () => {
      const i = loaded.findIndex((g) => g.key === key);
      if (i >= 0) {
        loaded.splice(i, 1);
        await call('unload', key);
      }
    });
  },
};

async function routeNow(req: RouteRequest): Promise<RouteOutcome> {
  const pack = useApp.getState().pack;
  const regions = pack.status === 'ready' ? pack.regions : [];
  // 1. One state whose roads reach both ends (smallest, most specific first).
  const both = regions
    .filter((r) => bboxContains(r.manifest, ...req.from) && bboxContains(r.manifest, ...req.to))
    .sort((a, b) => area(a) - area(b));
  let last: RouteOutcome = { ok: false, error: 'other-state' };
  for (const r of both) {
    last = await routeIn(r, { ...req, maxSnap: { from: ON_MAP, to: ON_MAP } });
    if (last.ok) return last;
  }
  // 2. Across state lines.
  const starts = await statesAt(regions, req.from, req);
  const ends = await statesAt(regions, req.to, req);
  const path = starts.length && ends.length ? chain(regions, starts, ends) : null;
  if (path && path.length > 1) {
    const across = await routeAcross(path, req);
    if (across.ok) return across;
    last = across;
  }
  // 3. An end far from any road (a field, a trail): the old behaviour, snapping to the nearest road.
  for (const r of both) {
    const loose = await routeIn(r, req);
    if (loose.ok) return loose;
  }
  return both.length || path ? last : { ok: false, error: 'other-state' };
}
