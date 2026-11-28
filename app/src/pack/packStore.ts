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
import { search } from '../search/searchClient';
import type { PackManifest } from './manifest';

export interface InstalledPack {
  key: string; // "<id>@<version>"
  manifest: PackManifest;
  /** Random-access handle to the vector tiles. */
  tiles: File;
  graph: File;
}

export type InstallProgress = (p: { file: string; loaded: number; total: number; overall: number }) => void;

async function packsDir(): Promise<FileSystemDirectoryHandle> {
  const root = await navigator.storage.getDirectory();
  return root.getDirectoryHandle('packs', { create: true });
}

async function readActive(): Promise<Record<string, string>> {
  try {
    const dir = await packsDir();
    const file = await (await dir.getFileHandle('active.json')).getFile();
    return JSON.parse(await file.text()) as Record<string, string>;
  } catch {
    return {};
  }
}

async function writeJson(dir: FileSystemDirectoryHandle, name: string, value: unknown): Promise<void> {
  const handle = await dir.getFileHandle(name, { create: true });
  const w = await handle.createWritable();
  await w.write(JSON.stringify(value));
  await w.close();
}

/** Streams a URL into an OPFS file while hashing it. Returns the hex SHA-256. */
async function downloadTo(url: string, dir: FileSystemDirectoryHandle, name: string,
  onBytes: (n: number) => void): Promise<string> {
  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok || !res.body) throw new Error(`Download failed (${res.status}) for ${name}`);
  const hasher = await createSHA256();
  hasher.init();
  const out = await (await dir.getFileHandle(name, { create: true })).createWritable();
  const reader = res.body.getReader();
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      hasher.update(value);
      await out.write(value);
      onBytes(value.byteLength);
    }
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
  async install(baseUrl: string, onProgress?: InstallProgress): Promise<InstalledPack> {
    const base = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
    const manifestRes = await fetch(`${base}manifest.json`, { cache: 'no-store' });
    if (!manifestRes.ok) throw new Error(`Pack manifest not found (${manifestRes.status})`);
    const manifest = (await manifestRes.json()) as PackManifest;
    const key = `${manifest.id}@${manifest.version}`;
    const total = manifest.files.reduce((s, f) => s + f.size, 0);
    let overall = 0;
    await ensureSpace(total);

    const root = await packsDir();
    await root.removeEntry(key, { recursive: true }).catch(() => undefined); // leftovers of a failed try
    const dir = await root.getDirectoryHandle(key, { create: true });
    try {
      for (const f of manifest.files) {
        let loaded = 0;
        const onBytes = (n: number) => {
          loaded += n;
          overall += n;
          onProgress?.({ file: f.name, loaded, total: f.size, overall: overall / total });
        };
        if (f.name === 'search.sqlite') {
          // Streams straight into SQLite's storage (verified on the way), never stored twice.
          await search.install(key, base + f.name, f.sha256, onBytes);
          continue;
        }
        const hash = await downloadTo(base + f.name, dir, f.name, onBytes);
        if (hash !== f.sha256) throw new Error(`Checksum mismatch for ${f.name}`);
      }
      await writeJson(dir, 'manifest.json', manifest);
    } catch (err) {
      await root.removeEntry(key, { recursive: true }).catch(() => undefined);
      await search.remove(key).catch(() => undefined);
      throw err;
    }

    // Switch over, then remove the previous version of this region.
    const active = await readActive();
    const previous = active[manifest.id];
    active[manifest.id] = key;
    await writeJson(root, 'active.json', active);
    if (previous && previous !== key) {
      await root.removeEntry(previous, { recursive: true }).catch(() => undefined);
      await search.remove(previous).catch(() => undefined);
    }
    return (await this.load(manifest.id))!;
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
    } catch {
      return null;
    }
  },

  /** Deletes a region: its files, its search database and its entry in active.json. */
  async remove(id: string): Promise<void> {
    const active = await readActive();
    const key = active[id];
    if (!key) return;
    const root = await packsDir();
    delete active[id];
    await writeJson(root, 'active.json', active);
    await root.removeEntry(key, { recursive: true }).catch(() => undefined);
    await search.remove(key).catch(() => undefined);
  },

  async installedIds(): Promise<string[]> {
    return Object.keys(await readActive());
  },
};
