import { describe, expect, it } from 'vitest';
import { client } from './rpc';

/** Just enough of a Worker for the client: records posts, lets the test fire events. */
class FakeWorker {
  onmessage: ((ev: MessageEvent) => void) | null = null;
  onerror: ((ev: ErrorEvent) => void) | null = null;
  onmessageerror: ((ev: MessageEvent) => void) | null = null;
  posted: { id: number; method: string }[] = [];
  postMessage(msg: { id: number; method: string }): void {
    this.posted.push(msg);
  }
}

type H = { ping: (p: number) => number };

describe('rpc client', () => {
  it('resolves answers by id', async () => {
    const w = new FakeWorker();
    const call = client<H>(w as unknown as Worker);
    const p = call('ping', 1);
    w.onmessage!({ data: { id: w.posted[0].id, ok: true, result: 2 } } as MessageEvent);
    await expect(p).resolves.toBe(2);
  });

  it('rejects every waiting call when the worker itself fails (no call hangs forever)', async () => {
    const w = new FakeWorker();
    const call = client<H>(w as unknown as Worker);
    const a = call('ping', 1);
    const b = call('ping', 2);
    w.onerror!({ message: 'out of memory', preventDefault() {} } as ErrorEvent);
    await expect(a).rejects.toThrow('out of memory');
    await expect(b).rejects.toThrow('out of memory');
    // Later calls still work if the worker answers.
    const c = call('ping', 3);
    w.onmessage!({ data: { id: w.posted[2].id, ok: true, result: 4 } } as MessageEvent);
    await expect(c).resolves.toBe(4);
  });
});
