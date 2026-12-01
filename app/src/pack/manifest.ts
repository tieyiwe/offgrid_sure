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
