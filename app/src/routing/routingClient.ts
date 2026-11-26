/** Main-thread handle to the routing worker. */
import { client } from '../lib/rpc';
import type { handlers } from './routing.worker';
import RoutingWorker from './routing.worker?worker';

const call = client<typeof handlers>(new RoutingWorker());

export const routing = {
  /** Hands the graph buffer to the worker (transferred, not copied). */
  load: (buffer: ArrayBuffer) => call('load', buffer, [buffer]),
  route: (req: Parameters<typeof handlers.route>[0]) => call('route', req),
};
