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
