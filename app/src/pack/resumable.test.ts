import { afterEach, describe, expect, it, vi } from 'vitest';
import { gzipSync } from 'node:zlib';
import { packFileChunks, resumableChunks } from './resumable';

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

/** Fake server for any payload. */
function serve(payload: Uint8Array, drops: number) {
  vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => {
    const range = (init?.headers as Record<string, string> | undefined)?.Range;
    const start = range ? Number(/bytes=(\d+)-/.exec(range)![1]) : 0;
    return new Response(body(payload.subarray(start), drops-- > 0 ? 40_000 : null), { status: start > 0 ? 206 : 200 });
  }));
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

  it('downloads the compressed copy, resumes, and yields the original bytes', async () => {
    // Pseudo-random bytes so the compressed copy is large enough for the connection to drop mid-way.
    const original = new Uint8Array(200_000);
    for (let i = 0; i < original.length; i += 65_536) crypto.getRandomValues(original.subarray(i, i + 65_536));
    const gz = new Uint8Array(gzipSync(original));
    expect(gz.length).toBeGreaterThan(80_000);
    serve(gz, 1);
    let transferred = 0;
    const parts: Uint8Array[] = [];
    const run = (async () => {
      const file = { name: 'search.sqlite', download: { name: 'search.sqlite.gz', encoding: 'gzip' as const } };
      for await (const c of packFileChunks('https://cdn.example/pack/', file, (n) => (transferred += n))) parts.push(c);
    })();
    await vi.runAllTimersAsync();
    await run;
    expect(Buffer.concat(parts)).toEqual(Buffer.from(original));
    expect(transferred).toBe(gz.length);
    expect((fetch as unknown as { mock: { calls: unknown[] } }).mock.calls.length).toBe(2); // dropped once, resumed once
  });

  it('joins a file served as parts, in order', async () => {
    const parts = { 'map.pmtiles.part000': DATA.subarray(0, 120_000), 'map.pmtiles.part001': DATA.subarray(120_000) };
    vi.stubGlobal('fetch', vi.fn(async (url: string) => new Response(body(parts[url.split('/').pop() as keyof typeof parts], null))));
    const got: Uint8Array[] = [];
    let bytes = 0;
    for await (const c of packFileChunks('https://cdn.example/p/', { name: 'map.pmtiles', parts: Object.keys(parts) }, (n) => (bytes += n))) got.push(c);
    const out = Uint8Array.from(got.flatMap((c) => Array.from(c)));
    expect(out).toEqual(DATA);
    expect(bytes).toBe(DATA.length);
  });

  it('stops a download that is bigger than the manifest says', async () => {
    serve(DATA, 0);
    const run = async () => {
      for await (const _c of packFileChunks('https://cdn.example/p/', { name: 'route.graph', size: 1000 }, () => undefined)) void _c;
    };
    await expect(run()).rejects.toThrow(/larger than its manifest/);
  });
});
