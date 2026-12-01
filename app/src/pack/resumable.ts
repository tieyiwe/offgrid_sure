/**
 * Downloads that survive dropped connections. Packs are hundreds of MB and people fetch them
 * on shaky networks (or right before a storm), so a broken stream resumes from the exact byte
 * where it stopped (HTTP Range) instead of starting over. Used by the main thread (tiles,
 * graph) and the search worker (search.sqlite).
 */

const MAX_RETRIES = 10;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Yields the response body of `url` as chunks, reconnecting with `Range: bytes=<received>-`
 * after a network failure. If a server ignores Range (200 instead of 206), the bytes already
 * received are skipped so the caller still sees one continuous stream.
 */
export async function* resumableChunks(url: string): AsyncGenerator<Uint8Array<ArrayBuffer>> {
  let received = 0;
  let failures = 0;
  for (;;) {
    let res: Response;
    try {
      res = await fetch(url, { cache: 'no-store', headers: received > 0 ? { Range: `bytes=${received}-` } : {} });
    } catch (err) {
      if (++failures > MAX_RETRIES) throw err;
      await wait(Math.min(30_000, 1000 * 2 ** (failures - 1)));
      continue;
    }
    if (!res.ok || !res.body) {
      if (res.status >= 500 && ++failures <= MAX_RETRIES) {
        await wait(Math.min(30_000, 1000 * 2 ** (failures - 1)));
        continue;
      }
      throw new Error(`Download failed (${res.status}) for ${url.split('/').pop()}`);
    }
    let skip = received > 0 && res.status !== 206 ? received : 0;
    const reader = res.body.getReader();
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) return;
        let chunk = value;
        if (skip > 0) {
          const cut = Math.min(skip, chunk.byteLength);
          skip -= cut;
          chunk = chunk.subarray(cut);
          if (chunk.byteLength === 0) continue;
        }
        received += chunk.byteLength;
        failures = 0; // progress made: reset the retry budget
        yield chunk;
      }
    } catch (err) {
      if (++failures > MAX_RETRIES) throw err;
      await wait(Math.min(30_000, 1000 * 2 ** (failures - 1)));
    }
  }
}

/**
 * Unpacks a gzip byte stream on the fly. `onRaw` reports compressed bytes received (for
 * progress); the yielded chunks are the original file. Resume still works because resuming
 * happens on the compressed bytes before they reach the decompressor.
 */
export async function* gunzipChunks(source: AsyncIterable<Uint8Array<ArrayBuffer>>, onRaw: (n: number) => void): AsyncGenerator<Uint8Array<ArrayBuffer>> {
  const ds = new DecompressionStream('gzip');
  const writer = ds.writable.getWriter();
  const pump = (async () => {
    try {
      for await (const chunk of source) {
        onRaw(chunk.byteLength);
        await writer.write(chunk);
      }
      await writer.close();
    } catch (err) {
      await writer.abort(err).catch(() => undefined);
      throw err;
    }
  })();
  pump.catch(() => undefined); // surfaced through the reader below
  const reader = ds.readable.getReader();
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    yield value as Uint8Array<ArrayBuffer>;
  }
  await pump;
}

/** Several consecutive files fetched as one stream (each part resumes on its own). */
async function* concatParts(base: string, names: string[]): AsyncGenerator<Uint8Array<ArrayBuffer>> {
  for (const n of names) yield* resumableChunks(base + n);
}

type DownloadableFile = { name: string; parts?: string[]; download?: { name: string; encoding: 'gzip'; parts?: string[] } };

/**
 * The file's chunks, from its compressed copy when the manifest offers one, joining split parts
 * when the file is served in pieces. Reports transferred bytes.
 */
export async function* packFileChunks(base: string, file: DownloadableFile, onBytes: (n: number) => void): AsyncGenerator<Uint8Array<ArrayBuffer>> {
  const served = file.download ?? file;
  const source = served.parts?.length ? concatParts(base, served.parts) : resumableChunks(base + served.name);
  if (file.download?.encoding === 'gzip') {
    yield* gunzipChunks(source, onBytes);
    return;
  }
  for await (const chunk of source) {
    onBytes(chunk.byteLength);
    yield chunk;
  }
}
