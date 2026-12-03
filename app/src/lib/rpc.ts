/**
 * Minimal typed request/response RPC over a Web Worker. Heavy work (routing, search) runs in
 * workers so the map stays at 60 fps on budget phones.
 */
/** A handler may report progress (e.g. bytes downloaded) before it returns. */
export type Progress = (value: number) => void;
type Handlers = Record<string, (payload: never, progress: Progress) => unknown>;

interface Request { id: number; method: string; payload: unknown }
interface Response { id: number; ok?: boolean; result?: unknown; error?: string; progress?: number }

/** Worker side: answer requests with the given handlers (async allowed). */
export function serve(handlers: Handlers): void {
  self.onmessage = async (ev: MessageEvent<Request>) => {
    const { id, method, payload } = ev.data;
    try {
      const fn = handlers[method];
      if (!fn) throw new Error(`Unknown method ${method}`);
      const result = await fn(payload as never, (progress) => (self as unknown as Worker).postMessage({ id, progress } satisfies Response));
      (self as unknown as Worker).postMessage({ id, ok: true, result } satisfies Response);
    } catch (err) {
      (self as unknown as Worker).postMessage({ id, ok: false, error: err instanceof Error ? err.message : String(err) } satisfies Response);
    }
  };
}

/** Main-thread side: call a worker method and await its result. */
export function client<H extends Handlers>(worker: Worker) {
  let nextId = 1;
  const pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void; onProgress?: Progress }>();
  worker.onmessage = (ev: MessageEvent<Response>) => {
    const p = pending.get(ev.data.id);
    if (!p) return;
    if (ev.data.progress !== undefined) return p.onProgress?.(ev.data.progress);
    pending.delete(ev.data.id);
    if (ev.data.ok) p.resolve(ev.data.result);
    else p.reject(new Error(ev.data.error));
  };
  // Handler errors are answered above; these events mean the worker itself failed (script
  // didn't load, out of memory loading a big graph, unreadable message). Without this, every
  // waiting call would hang forever (route stuck on "calculating", reroute never retried).
  const failAll = (reason: string) => {
    for (const p of pending.values()) p.reject(new Error(reason));
    pending.clear();
  };
  worker.onerror = (ev: ErrorEvent) => {
    ev.preventDefault();
    failAll(ev.message || 'Worker failed');
  };
  worker.onmessageerror = () => failAll('Worker message could not be read');
  return function call<M extends keyof H & string>(
    method: M,
    payload: Parameters<H[M]>[0],
    transfer: Transferable[] = [],
    onProgress?: Progress,
  ): Promise<Awaited<ReturnType<H[M]>>> {
    return new Promise((resolve, reject) => {
      const id = nextId++;
      pending.set(id, { resolve: resolve as (v: unknown) => void, reject, onProgress });
      worker.postMessage({ id, method, payload } satisfies Request, transfer);
    });
  };
}
