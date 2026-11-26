/**
 * Grid spatial index over road segments, used to snap a GPS fix or a search result to the
 * nearest road the chosen travel mode may use. Built once when a pack is loaded.
 */
import { type RoadGraph, SEG_CAR_BWD, SEG_CAR_FWD, SEG_FOOT, segmentCoords } from './graph';
import { distance, type LonLat, projectOnPiece } from './geo';

export type TravelMode = 'drive' | 'walk';

export interface Snap {
  seg: number;
  /** Metres along the segment from segU to the snapped point. */
  along: number;
  point: LonLat;
  /** Distance from the query point to the road, metres. */
  offset: number;
}

const CELL = 0.005; // degrees, roughly 400-550 m

export function modeAllowsSegment(flags: number, mode: TravelMode): boolean {
  return mode === 'walk' ? (flags & SEG_FOOT) !== 0 : (flags & (SEG_CAR_FWD | SEG_CAR_BWD)) !== 0;
}

export class SegmentIndex {
  private readonly minLon: number;
  private readonly minLat: number;
  private readonly cols: number;
  private readonly rows: number;
  private readonly cellStart: Uint32Array;
  private readonly cellSegs: Uint32Array;

  constructor(private readonly g: RoadGraph) {
    let minLon = Infinity, minLat = Infinity, maxLon = -Infinity, maxLat = -Infinity;
    for (let i = 0; i < g.nodeCount; i++) {
      const lon = g.nodeLon[i] / 1e6, lat = g.nodeLat[i] / 1e6;
      if (lon < minLon) minLon = lon;
      if (lon > maxLon) maxLon = lon;
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;
    }
    this.minLon = minLon;
    this.minLat = minLat;
    this.cols = Math.max(1, Math.ceil((maxLon - minLon) / CELL) + 1);
    this.rows = Math.max(1, Math.ceil((maxLat - minLat) / CELL) + 1);

    // Two passes (count, then fill) so the index is two flat typed arrays.
    const counts = new Uint32Array(this.cols * this.rows + 1);
    this.forEachSegmentCell((cell) => counts[cell]++);
    this.cellStart = new Uint32Array(counts.length);
    for (let i = 1; i < counts.length; i++) this.cellStart[i] = this.cellStart[i - 1] + counts[i - 1];
    this.cellSegs = new Uint32Array(this.cellStart[counts.length - 1]);
    const fill = this.cellStart.slice();
    this.forEachSegmentCell((cell, seg) => (this.cellSegs[fill[cell]++] = seg));
  }

  /** Calls fn once per (cell, segment) pair, covering each piece's bounding box. */
  private forEachSegmentCell(fn: (cell: number, seg: number) => void): void {
    const g = this.g;
    const seen = new Set<number>();
    for (let s = 0; s < g.segCount; s++) {
      seen.clear();
      let pLon = g.nodeLon[g.segU[s]], pLat = g.nodeLat[g.segU[s]];
      const visitPiece = (lon: number, lat: number) => {
        const x0 = this.col(Math.min(pLon, lon) / 1e6), x1 = this.col(Math.max(pLon, lon) / 1e6);
        const y0 = this.row(Math.min(pLat, lat) / 1e6), y1 = this.row(Math.max(pLat, lat) / 1e6);
        for (let y = y0; y <= y1; y++) {
          for (let x = x0; x <= x1; x++) {
            const cell = y * this.cols + x;
            if (!seen.has(cell)) {
              seen.add(cell);
              fn(cell, s);
            }
          }
        }
        pLon = lon;
        pLat = lat;
      };
      for (let i = g.segGeomStart[s]; i < g.segGeomStart[s + 1]; i++) visitPiece(g.geomLon[i], g.geomLat[i]);
      visitPiece(g.nodeLon[g.segV[s]], g.nodeLat[g.segV[s]]);
    }
  }

  private col(lon: number): number {
    return Math.min(this.cols - 1, Math.max(0, Math.floor((lon - this.minLon) / CELL)));
  }

  private row(lat: number): number {
    return Math.min(this.rows - 1, Math.max(0, Math.floor((lat - this.minLat) / CELL)));
  }

  /** Nearest segment the mode may use (and not blocked) within maxMetres, or null. */
  nearest(p: LonLat, mode: TravelMode, blocked: ReadonlySet<number> = new Set(), maxMetres = 3000): Snap | null {
    const g = this.g;
    const cx = Math.floor((p[0] - this.minLon) / CELL);
    const cy = Math.floor((p[1] - this.minLat) / CELL);
    const cellMetres = CELL * 111_000 * Math.cos((p[1] * Math.PI) / 180);
    const maxRing = Math.ceil(maxMetres / cellMetres) + 1;
    let best: Snap | null = null;
    const checked = new Set<number>();

    for (let ring = 0; ring <= maxRing; ring++) {
      // Every point in ring r is at least (r - 1) cells away, so stop once that exceeds the best.
      if (best && (ring - 1) * cellMetres > best.offset) break;
      for (let y = cy - ring; y <= cy + ring; y++) {
        if (y < 0 || y >= this.rows) continue;
        for (let x = cx - ring; x <= cx + ring; x++) {
          if (x < 0 || x >= this.cols) continue;
          if (Math.max(Math.abs(x - cx), Math.abs(y - cy)) !== ring) continue;
          const cell = y * this.cols + x;
          for (let i = this.cellStart[cell]; i < this.cellStart[cell + 1]; i++) {
            const s = this.cellSegs[i];
            if (checked.has(s) || blocked.has(s) || !modeAllowsSegment(g.segFlags[s], mode)) continue;
            checked.add(s);
            const coords = segmentCoords(g, s);
            let walked = 0;
            for (let k = 1; k < coords.length; k++) {
              const pieceLen = distance(coords[k - 1], coords[k]);
              const { point, t } = projectOnPiece(p, coords[k - 1], coords[k]);
              const offset = distance(p, point);
              if (!best || offset < best.offset) {
                best = { seg: s, along: Math.min(g.segLength[s], walked + pieceLen * t), point, offset };
              }
              walked += pieceLen;
            }
          }
        }
      }
    }
    return best && best.offset <= maxMetres ? best : null;
  }
}
