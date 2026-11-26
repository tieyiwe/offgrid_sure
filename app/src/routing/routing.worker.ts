/// <reference lib="webworker" />
import { serve } from '../lib/rpc';
import { type RouteRequest, RoutingEngine } from './engine';

let engine: RoutingEngine | null = null;

export const handlers = {
  load(buffer: ArrayBuffer) {
    engine = new RoutingEngine(buffer);
    return engine.stats();
  },
  route(req: RouteRequest) {
    if (!engine) throw new Error('Routing graph not loaded');
    return engine.route(req);
  },
};

serve(handlers);
