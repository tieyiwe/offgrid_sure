/// <reference lib="webworker" />
/**
 * Routing worker. Holds the road graphs of the states in use (the client keeps at most two
 * loaded to spare phone memory) and routes within one of them; the client joins states for trips across state lines.
 */
import { serve } from '../lib/rpc';
import { type RouteRequest, RoutingEngine } from './engine';
import type { LonLat } from './geo';
import type { TravelMode } from './snap';

const engines = new Map<string, RoutingEngine>();

function engine(key: string): RoutingEngine {
  const e = engines.get(key);
  if (!e) throw new Error('Routing graph not loaded');
  return e;
}

export const handlers = {
  load({ key, buffer }: { key: string; buffer: ArrayBuffer }) {
    const engine = new RoutingEngine(buffer);
    engines.set(key, engine);
    return engine.stats();
  },
  unload(key: string) {
    return engines.delete(key);
  },
  borderCandidates(a: { region: string; other: [number, number, number, number]; from: LonLat; to: LonLat; mode: TravelMode; limit: number }) {
    return engine(a.region).borderCandidates(a.other, a.from, a.to, a.mode, a.limit);
  },
  covers(a: { region: string; points: LonLat[]; mode: TravelMode; maxSnap: number }) {
    return engine(a.region).covers(a.points, a.mode, a.maxSnap);
  },
  route(req: RouteRequest & { region: string }) {
    const engine = engines.get(req.region);
    if (!engine) throw new Error('Routing graph not loaded');
    return engine.route(req);
  },
};

serve(handlers);
