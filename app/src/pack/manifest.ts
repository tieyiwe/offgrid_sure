/** Pack manifest written by pipeline/manifest.py. */
export interface PackFile {
  name: 'map.pmtiles' | 'search.sqlite' | 'route.graph';
  size: number;
  sha256: string;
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

export const packSize = (m: PackManifest) => m.files.reduce((s, f) => s + f.size, 0);

export const bboxContains = (m: PackManifest, lon: number, lat: number) =>
  lon >= m.bbox[0] && lon <= m.bbox[2] && lat >= m.bbox[1] && lat <= m.bbox[3];
