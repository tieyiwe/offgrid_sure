/** Pack manifest written by pipeline/manifest.py. */
export interface PackFile {
  name: 'map.pmtiles' | 'search.sqlite' | 'route.graph';
  /** Size on the device (unpacked). */
  size: number;
  /** SHA-256 of the unpacked file. */
  sha256: string;
  /** Compressed copy to download instead, unpacked while saving (packs built after Nov 2026). */
  download?: { name: string; size: number; encoding: 'gzip'; parts?: string[] };
  /**
   * Files over ~250 MB are served as consecutive parts (the CDN upload limit is 300 MB). The app
   * downloads them in order as one stream. Applies to `download` when present, else to `name`.
   */
  parts?: string[];
}

export interface PackManifest {
  formatVersion: 1;
  id: string; // e.g. "us-md"
  name: string; // e.g. "Maryland"
  version: string; // ISO date of the OSM data
  bbox: [number, number, number, number]; // minLon, minLat, maxLon, maxLat
  attribution: string;
  files: PackFile[];
}

/** Space the pack takes on the device. */
export const packSize = (m: PackManifest) => m.files.reduce((s, f) => s + f.size, 0);

/** Bytes actually transferred (compressed where the pack offers it). */
export const downloadSize = (m: PackManifest) => m.files.reduce((s, f) => s + (f.download?.size ?? f.size), 0);

export const bboxContains = (m: PackManifest, lon: number, lat: number) =>
  lon >= m.bbox[0] && lon <= m.bbox[2] && lat >= m.bbox[1] && lat <= m.bbox[3];

/** Largest file a pack may declare (Texas/California stay well under this). */
const MAX_FILE_BYTES = 3e9;
const FILE_NAMES = ['map.pmtiles', 'search.sqlite', 'route.graph'] as const;

/**
 * Checks a manifest fetched from the network before anything uses it: right region, known file
 * names only, sane sizes, hex checksums, and part names that stay inside the pack's folder. A
 * tampered or corrupted manifest is rejected instead of steering downloads or file paths.
 */
export function validateManifest(value: unknown, expectedId?: string): PackManifest {
  const fail = (why: string): never => {
    throw new Error(`Invalid pack manifest: ${why}`);
  };
  const m = value as PackManifest;
  if (!m || typeof m !== 'object') fail('not an object');
  if (m.formatVersion !== 1) fail('unsupported format');
  if (typeof m.id !== 'string' || !/^[a-z]{2}-[a-z]{2,3}$/.test(m.id)) fail('bad id');
  if (expectedId && m.id !== expectedId) fail(`expected ${expectedId}, got ${m.id}`);
  if (typeof m.name !== 'string' || m.name.length > 80) fail('bad name');
  if (typeof m.version !== 'string' || !/^[0-9TZ:.-]{8,25}$/.test(m.version)) fail('bad version');
  if (!Array.isArray(m.bbox) || m.bbox.length !== 4 || !m.bbox.every((v) => Number.isFinite(v))) fail('bad bbox');
  const [w, s, e, n] = m.bbox;
  if (w < -180 || e > 180 || s < -90 || n > 90 || w >= e || s >= n) fail('bbox out of range');
  if (!Array.isArray(m.files) || m.files.length !== FILE_NAMES.length) fail('bad file list');
  const size = (v: unknown) => Number.isInteger(v) && (v as number) > 0 && (v as number) <= MAX_FILE_BYTES;
  const seen = new Set<string>();
  for (const f of m.files) {
    if (!FILE_NAMES.includes(f?.name) || seen.has(f.name)) fail('unknown or duplicate file');
    seen.add(f.name);
    if (!size(f.size)) fail(`bad size for ${f.name}`);
    if (typeof f.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(f.sha256)) fail(`bad checksum for ${f.name}`);
    if (f.download !== undefined) {
      if (f.download.name !== `${f.name}.gz` || f.download.encoding !== 'gzip' || !size(f.download.size)) fail(`bad download for ${f.name}`);
    }
    const served = f.download ?? f;
    const parts = served.parts;
    if (parts !== undefined) {
      const ok = Array.isArray(parts) && parts.length > 0 && parts.length <= 50
        && parts.every((p, i) => p === `${served.name}.part${String(i).padStart(3, '0')}`);
      if (!ok) fail(`bad parts for ${f.name}`);
    }
  }
  return m;
}
