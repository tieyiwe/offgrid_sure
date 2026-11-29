import { afterEach, describe, expect, it, vi } from 'vitest';
import { resumableChunks } from './resumable';

const DATA = Uint8Array.from({ length: 300_000 }, (_, i) => (i * 7) % 251);

/** A response body that sends `bytes` then dies with a network error (or ends cleanly). */
function body(bytes: Uint8Array, dieAfter: number | null): ReadableStream<Uint8Array> {
  let sent = 0;
  return new ReadableStream({
    pull(ctrl) {
      if (dieAfter !== null && sent >= dieAfter) return ctrl.error(new TypeError('network error'));
      if (sent >= bytes.length) return ctrl.close();
      const chunk = bytes.subarray(sent, sent + 16_384);
      sent += chunk.length;
      ctrl.enqueue(chunk);
    },
  });
}

/** Fake server: drops the first `drops` connections after ~100 KB; honours Range unless told not to. */
function fakeServer(drops: number, honourRange: boolean) {
  const ranges: (string | null)[] = [];
  vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => {
    const range = (init?.headers as Record<string, string> | undefined)?.Range ?? null;
    ranges.push(range);
    const start = honourRange && range ? Number(/bytes=(\d+)-/.exec(range)![1]) : 0;
    const dieAfter = drops-- > 0 ? 100_000 : null;
    return new Response(body(DATA.subarray(start), dieAfter), { status: start > 0 ? 206 : 200 });
  }));
  return ranges;
}

async function collect(): Promise<Uint8Array> {
  const parts: Uint8Array[] = [];
  for await (const c of resumableChunks('https://cdn.example/pack/map.pmtiles')) parts.push(c);
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

describe('resumable downloads', () => {
  afterEach(() => vi.unstubAllGlobals());
  vi.useFakeTimers({ toFake: ['setTimeout'] });

  it('resumes from the last byte after dropped connections', async () => {
    const ranges = fakeServer(2, true);
    const done = collect();
    await vi.runAllTimersAsync();
    expect(await done).toEqual(DATA);
    expect(ranges[0]).toBeNull();
    expect(ranges.slice(1).every((r) => r?.startsWith('bytes='))).toBe(true);
  });

  it('still produces the exact file when the server ignores Range', async () => {
    fakeServer(1, false);
    const done = collect();
    await vi.runAllTimersAsync();
    expect(await done).toEqual(DATA);
  });

  it('gives up after repeated failures with no progress', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('offline'); }));
    const done = collect();
    const check = expect(done).rejects.toThrow('offline');
    await vi.runAllTimersAsync();
    await check;
  });
});
