import { describe, expect, it } from 'vitest';
import { client } from './rpc';

/** Just enough of a Worker for the client: records posts, lets the test fire events. */
class FakeWorker {
  onmessage: ((ev: MessageEvent) => void) | null = null;
  onerror: ((ev: ErrorEvent) => void) | null = null;
  onmessageerror: ((ev: MessageEvent) => void) | null = null;
  posted: { id: number; method: string }[] = [];
  terminated = false;
  postMessage(msg: { id: number; method: string }): void {
    this.posted.push(msg);
  }
  terminate(): void {
    this.terminated = true;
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

  it('with a factory, a dead worker is replaced and later calls go to the new one', async () => {
    const made: FakeWorker[] = [];
    let restarts = 0;
    const call = client<H>(() => { const w = new FakeWorker(); made.push(w); return w as unknown as Worker; }, { onRestart: () => { restarts++; } });
    const a = call('ping', 1);
    made[0].onerror!({ message: 'out of memory', preventDefault() {} } as ErrorEvent);
    await expect(a).rejects.toThrow('out of memory');
    expect(made[0].terminated).toBe(true);
    expect(made).toHaveLength(2);
    expect(restarts).toBe(1);
    const b = call('ping', 2);
    expect(made[1].posted).toHaveLength(1);
    made[1].onmessage!({ data: { id: made[1].posted[0].id, ok: true, result: 3 } } as MessageEvent);
    await expect(b).resolves.toBe(3);
  });
});
