/**
 * On-device pack storage (OPFS, the browser's private file system; Capacitor WebViews expose it too).
 *
 * Layout:   /packs/<id>@<version>/manifest.json, map.pmtiles, route.graph
 *           /packs/active.json            { "<id>": "<id>@<version>" }
 *           search.sqlite lives in the search worker's SQLite VFS under the same key.
 *
 * Install is crash-safe: files are streamed into a fresh versioned folder and every file's
 * SHA-256 is checked. Only then does active.json switch to the new version, and the old
 * version is deleted afterwards. A failed or interrupted download never touches the old pack.
 */
import { createSHA256 } from 'hash-wasm';
import { packFileChunks, setDownloadToken } from './resumable';
import { search } from '../search/searchClient';
import { downloadSize, type PackFile, type PackManifest, packSize, validateManifest } from './manifest';

export interface InstalledPack {
  key: string; // "<id>@<version>"
  manifest: PackManifest;
  /** Random-access handle to the vector tiles. */
  tiles: File;
  graph: File;
  /** After an install: deletes the version this one replaced. Call once the new one is open. */
  retire?: () => Promise<void>;
}

export type InstallProgress = (p: { file: string; loaded: number; total: number; overall: number }) => void;

async function packsDir(): Promise<FileSystemDirectoryHandle> {
  const root = await navigator.storage.getDirectory();
  return root.getDirectoryHandle('packs', { create: true });
}

const isNotFound = (err: unknown) => err instanceof DOMException && err.name === 'NotFoundError';

/**
 * The installed states (id -> folder). Only a missing file means "nothing installed": any other
 * error is thrown, because treating a passing storage hiccup as "nothing installed" would make
 * cleanup() delete every map on the phone (and an offline user couldn't download them again).
 * A damaged list is rebuilt from the verified folders on disk.
 */
async function readActive(): Promise<Record<string, string>> {
  const dir = await packsDir();
  let text: string;
  try {
    text = await (await (await dir.getFileHandle('active.json')).getFile()).text();
  } catch (err) {
    if (isNotFound(err)) return {};
    throw err;
  }
  try {
    const parsed = JSON.parse(text) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed as Record<string, string>;
  } catch { /* damaged: rebuilt below */ }
  return rebuildActive(dir);
}

/** From the folders that finished installing (they hold manifest.json): the newest per state. */
async function rebuildActive(dir: FileSystemDirectoryHandle): Promise<Record<string, string>> {
  const best: Record<string, string> = {};
  for await (const [name, handle] of dir as unknown as AsyncIterable<[string, FileSystemHandle]>) {
    if (handle.kind !== 'directory') continue;
    try {
      await (handle as FileSystemDirectoryHandle).getFileHandle('manifest.json');
    } catch {
      continue; // an interrupted download
    }
    const id = name.split('@')[0];
    if (!best[id] || name > best[id]) best[id] = name; // version then nonce sort as text
  }
  await writeJson(dir, 'active.json', best);
  return best;
}

/**
 * Serializes every read-modify-write of active.json. An update of one state and a download of
 * another can finish together (or a delete can land mid-install); without this, both read the
 * same old list and the last write drops the other state, whose files cleanup() then deletes
 * as "leftovers" on the next start.
 */
let activeLock: Promise<unknown> = Promise.resolve();
function changeActive<T>(change: (active: Record<string, string>, root: FileSystemDirectoryHandle) => Promise<T> | T): Promise<T> {
  const run = activeLock.then(async () => {
    const active = await readActive();
    const root = await packsDir();
    const out = await change(active, root);
    await writeJson(root, 'active.json', active);
    return out;
  });
  activeLock = run.catch(() => undefined);
  return run;
}

async function writeJson(dir: FileSystemDirectoryHandle, name: string, value: unknown): Promise<void> {
  const handle = await dir.getFileHandle(name, { create: true });
  const w = await handle.createWritable();
  await w.write(JSON.stringify(value));
  await w.close();
}

/** Streams a URL into an OPFS file while hashing it. Returns the hex SHA-256. */
async function downloadTo(base: string, file: PackFile, dir: FileSystemDirectoryHandle,
  onBytes: (n: number) => void, stopped: () => boolean = () => false): Promise<string> {
  const hasher = await createSHA256();
  hasher.init();
  const out = await (await dir.getFileHandle(file.name, { create: true })).createWritable();
  try {
    // Compressed when offered, and survives dropped connections (pack/resumable.ts).
    // Network chunks are small (~16-64 KB) and each disk write has a fixed cost, so they are
    // gathered into ~4 MB writes: noticeably faster on phones, with bounded memory.
    const WRITE_BYTES = 4 << 20;
    let pending: Uint8Array<ArrayBuffer>[] = [];
    let pendingBytes = 0;
    const flush = async () => {
      if (!pendingBytes) return;
      const buf = new Uint8Array(pendingBytes);
      let at = 0;
      for (const c of pending) {
        buf.set(c, at);
        at += c.byteLength;
      }
      pending = [];
      pendingBytes = 0;
      await out.write(buf);
    };
    for await (const chunk of packFileChunks(base, file, onBytes)) {
      if (stopped()) throw new Error('stopped'); // another file of this pack failed: stop spending data
      hasher.update(chunk);
      pending.push(chunk);
      pendingBytes += chunk.byteLength;
      if (pendingBytes >= WRITE_BYTES) await flush();
    }
    await flush();
    await out.close();
  } catch (err) {
    await out.abort().catch(() => undefined); // keep the real error, not "cannot close errored stream"
    throw err;
  }
  return hasher.digest('hex');
}

/** Thrown before downloading when the device lacks room; `needed` is in bytes. */
export class NotEnoughSpaceError extends Error {
  constructor(readonly needed: number, readonly free: number) {
    super('not-enough-space');
  }
}

/**
 * The old version stays usable until the new one is verified, so an update briefly needs room
 * for the whole new pack next to the old one. Check first instead of failing halfway.
 */
async function ensureSpace(bytes: number): Promise<void> {
  const est = await navigator.storage.estimate?.();
  if (!est?.quota) return; // unknown: try anyway
  const free = est.quota - (est.usage ?? 0);
  const needed = bytes + 50e6; // margin for SQLite journals and metadata
  if (free < needed) throw new NotEnoughSpaceError(needed, free);
}

export const packStore = {
  /** Asks the browser not to evict our storage under pressure (best effort). */
  async requestPersistence(): Promise<boolean> {
    return (await navigator.storage.persisted?.()) || ((await navigator.storage.persist?.()) ?? false);
  },

  /** Downloads, verifies and activates a pack from `baseUrl` (folder holding manifest.json). */
  async install(baseUrl: string, onProgress?: InstallProgress, expectedId?: string, token: string | null = null): Promise<InstalledPack> {
    setDownloadToken(token);
    const base = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
    const manifestRes = await fetch(`${base}manifest.json`, { cache: 'no-store' });
    if (!manifestRes.ok) throw new Error(`Pack manifest not found (${manifestRes.status})`);
    const manifest = validateManifest(await manifestRes.json(), expectedId);
    // A fresh folder for every attempt (even the same version), so a retry can never touch the
    // map that is currently working; the old folder goes only after the new one is verified.
    const key = `${manifest.id}@${manifest.version}~${Date.now().toString(36)}`;
    const total = downloadSize(manifest); // progress counts bytes transferred
    let overall = 0;
    await ensureSpace(packSize(manifest)); // space counts unpacked size

    const root = await packsDir();
    const dir = await root.getDirectoryHandle(key, { create: true });
    try {
      // All files at once: several connections fill a phone's link far better than one (most of
      // all on mobile networks with high latency), and unpacking, hashing and writing one file
      // overlap with downloading the others. Each file still resumes on its own.
      let failure: unknown = null;
      const results = await Promise.allSettled(manifest.files.map(async (f) => {
        let loaded = 0;
        const onBytes = (n: number) => {
          loaded += n;
          overall += n;
          onProgress?.({ file: f.name, loaded, total: f.size, overall: overall / total });
        };
        try {
          if (f.name === 'search.sqlite') {
            // Streams straight into SQLite's storage (verified on the way), never stored twice.
            await search.install(key, base, f, onBytes, token);
            return;
          }
          const hash = await downloadTo(base, f, dir, onBytes, () => failure !== null);
          if (hash !== f.sha256) throw new Error(`Checksum mismatch for ${f.name}`);
        } catch (err) {
          failure ??= err; // the first real error is the one people see
          throw err;
        }
      }));
      if (results.some((r) => r.status === 'rejected')) throw failure;
      await writeJson(dir, 'manifest.json', manifest);
    } catch (err) {
      await root.removeEntry(key, { recursive: true }).catch(() => undefined);
      await search.remove(key).catch(() => undefined);
      throw err;
    }

    // Switch over, then remove the previous version of this region.
    const previous = await changeActive((active) => {
      const prev = active[manifest.id];
      active[manifest.id] = key;
      return prev;
    });
    // The previous version stays on disk (and open on screen) until the caller has switched to the
    // new one: deleting it first would blank the map and search if switching failed.
    const retire = async () => {
      if (!previous || previous === key) return;
      await root.removeEntry(previous, { recursive: true }).catch(() => undefined);
      await search.remove(previous).catch(() => undefined);
    };
    const tiles = await (await dir.getFileHandle('map.pmtiles')).getFile();
    const graph = await (await dir.getFileHandle('route.graph')).getFile();
    return { key, manifest, tiles, graph, retire };
  },

  /** Opens the active version of a region, or null if it is not installed. */
  async load(id: string): Promise<InstalledPack | null> {
    const key = (await readActive())[id];
    if (!key) return null;
    try {
      const dir = await (await packsDir()).getDirectoryHandle(key);
      const manifest = JSON.parse(await (await (await dir.getFileHandle('manifest.json')).getFile()).text()) as PackManifest;
      const tiles = await (await dir.getFileHandle('map.pmtiles')).getFile();
      const graph = await (await dir.getFileHandle('route.graph')).getFile();
      return { key, manifest, tiles, graph };
    } catch (err) {
      // Missing files (storage cleared by the OS): not installed. Anything else is a real error,
      // and must not lead to forgetting (and then deleting) a map that is still there.
      if (isNotFound(err)) return null;
      throw err;
    }
  },

  /** Deletes a region: its files, its search database and its entry in active.json. */
  async remove(id: string): Promise<void> {
    const key = await changeActive((active) => {
      const k = active[id];
      delete active[id];
      return k;
    });
    if (!key) return;
    const root = await packsDir();
    await root.removeEntry(key, { recursive: true }).catch(() => undefined);
    await search.remove(key).catch(() => undefined);
  },

  /** Forgets a region whose files are gone (e.g. storage cleared by the OS) so it can be re-downloaded. */
  async forget(id: string): Promise<void> {
    await changeActive((active) => {
      delete active[id];
    });
  },

  /** Deletes leftovers of interrupted downloads: folders and search DBs no region points to. */
  async cleanup(): Promise<void> {
    const keep = new Set(Object.values(await readActive()));
    const root = await packsDir();
    const stale: string[] = [];
    for await (const [name, handle] of root as unknown as AsyncIterable<[string, FileSystemHandle]>) {
      if (handle.kind === 'directory' && !keep.has(name)) stale.push(name);
    }
    await Promise.all(stale.map((name) => root.removeEntry(name, { recursive: true }).catch(() => undefined)));
    await search.prune([...keep]).catch(() => undefined);
  },

  async installedIds(): Promise<string[]> {
    return Object.keys(await readActive());
  },
};
