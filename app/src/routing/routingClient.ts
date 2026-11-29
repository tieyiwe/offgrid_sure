/**
 * Main-thread routing: picks the installed state whose road graph covers both ends of the trip
 * (each pack includes ~5 km of its neighbours, so trips near a state line work), loads that
 * graph into the worker on demand, and caps graph memory (~200 MB) for 2-3 GB phones.
 */
import { client } from '../lib/rpc';
import { bboxContains } from '../pack/manifest';
import { type Region, useApp } from '../store/appStore';
import type { RouteOutcome, RouteRequest } from './engine';
import type { handlers } from './routing.worker';
import RoutingWorker from './routing.worker?worker';

const call = client<typeof handlers>(new RoutingWorker());
/** Road graphs kept in memory at once (Virginia and Pennsylvania are ~170 MB each). */
const MAX_GRAPH_BYTES = 200e6;
const loaded: { key: string; bytes: number }[] = []; // least recently used first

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
    const i = loaded.findIndex((g) => g.key === key);
    if (i >= 0) {
      loaded.splice(i, 1);
      await call('unload', key);
    }
  },
};
