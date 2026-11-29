/**
 * Main-thread routing: picks the installed state whose road graph covers both ends of the trip
 * (each pack includes ~5 km of its neighbours, so trips near a state line work), loads that
 * graph into the worker on demand, and keeps at most two graphs in memory.
 */
import { client } from '../lib/rpc';
import { bboxContains } from '../pack/manifest';
import { type Region, useApp } from '../store/appStore';
import type { RouteOutcome, RouteRequest } from './engine';
import type { handlers } from './routing.worker';
import RoutingWorker from './routing.worker?worker';

const call = client<typeof handlers>(new RoutingWorker());
const MAX_LOADED = 2;
const loaded: string[] = []; // least recently used first

async function ensureGraph(region: Region): Promise<void> {
  const i = loaded.indexOf(region.key);
  if (i >= 0) {
    loaded.push(...loaded.splice(i, 1));
    return;
  }
  const buffer = await region.graph.arrayBuffer();
  await call('load', { key: region.key, buffer }, [buffer]);
  loaded.push(region.key);
  while (loaded.length > MAX_LOADED) await call('unload', loaded.shift()!);
}

const area = (r: Region) => (r.manifest.bbox[2] - r.manifest.bbox[0]) * (r.manifest.bbox[3] - r.manifest.bbox[1]);

export const routing = {
  async route(req: RouteRequest): Promise<RouteOutcome> {
    const pack = useApp.getState().pack;
    const regions = pack.status === 'ready' ? pack.regions : [];
    // States covering both ends; smallest (most specific) first.
    const candidates = regions
      .filter((r) => bboxContains(r.manifest, ...req.from) && bboxContains(r.manifest, ...req.to))
      .sort((a, b) => area(a) - area(b));
    if (candidates.length === 0) return { ok: false, error: 'other-state' };
    let last: RouteOutcome = { ok: false, error: 'no-route' };
    for (const r of candidates) {
      await ensureGraph(r);
      last = await call('route', { ...req, region: r.key });
      if (last.ok) return last;
    }
    return last;
  },

  /** Drops a graph from memory (e.g. after its state was updated or deleted). */
  async forget(key: string): Promise<void> {
    const i = loaded.indexOf(key);
    if (i >= 0) {
      loaded.splice(i, 1);
      await call('unload', key);
    }
  },
};
