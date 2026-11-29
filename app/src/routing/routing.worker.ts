/// <reference lib="webworker" />
/**
 * Routing worker. Holds the road graphs of the states in use (the client keeps at most two
 * loaded to spare phone memory) and routes within one of them.
 */
import { serve } from '../lib/rpc';
import { type RouteRequest, RoutingEngine } from './engine';

const engines = new Map<string, RoutingEngine>();

export const handlers = {
  load({ key, buffer }: { key: string; buffer: ArrayBuffer }) {
    const engine = new RoutingEngine(buffer);
    engines.set(key, engine);
    return engine.stats();
  },
  unload(key: string) {
    return engines.delete(key);
  },
  route(req: RouteRequest & { region: string }) {
    const engine = engines.get(req.region);
    if (!engine) throw new Error('Routing graph not loaded');
    return engine.route(req);
  },
};

serve(handlers);
