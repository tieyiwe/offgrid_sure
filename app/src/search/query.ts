/**
 * Pure search helpers (no SQLite dependency) so they can be unit-tested:
 * building a safe FTS5 query from free text and ranking hits by relevance + proximity.
 */
import { distance, type LonLat } from '../routing/geo';

export type FeatureKind = 'poi' | 'address' | 'street' | 'place';

export interface SearchHit {
  id: number;
  kind: FeatureKind;
  category: string;
  name: string;
  address: string;
  city: string;
  lat: number;
  lon: number;
  /** FTS5 bm25 score (lower is better). */
  rank: number;
}

export interface RankedHit extends SearchHit {
  /** Metres from the reference point, when one is given. */
  distance?: number;
}

/** Common US/FR street-type abbreviations people type, mapped to the full OSM spelling. */
const SYNONYMS: Record<string, string> = {
  st: 'street', ave: 'avenue', av: 'avenue', rd: 'road', dr: 'drive', blvd: 'boulevard', ln: 'lane',
  ct: 'court', pl: 'place', hwy: 'highway', pkwy: 'parkway', cir: 'circle', ter: 'terrace', sq: 'square',
  n: 'north', s: 'south', e: 'east', w: 'west', mt: 'mount', ft: 'fort', hosp: 'hospital',
};

/** Free text -> FTS5 MATCH expression. Returns null when there is nothing searchable. */
export function toFtsQuery(input: string): string | null {
  const tokens = input
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .slice(0, 8);
  if (tokens.length === 0) return null;
  const parts = tokens.map((t, i) => {
    const isLast = i === tokens.length - 1;
    const syn = SYNONYMS[t];
    // Prefix-match the token the user is still typing; whole words otherwise (much faster).
    const term = isLast || t.length < 3 ? `"${t}"*` : `"${t}"`;
    return syn ? `(${term} OR "${syn}")` : term;
  });
  return parts.join(' AND ');
}

const KIND_BONUS: Record<FeatureKind, number> = { place: 3, poi: 2, street: 1, address: 1 };

/**
 * Re-rank SQLite hits: text relevance first, then nearness to `near` (user or map centre),
 * then feature kind. Also removes duplicate street rows that are close together.
 */
export function rankHits(hits: SearchHit[], near: LonLat | null, limit = 12): RankedHit[] {
  const scored = hits.map((h) => {
    const d = near ? distance(near, [h.lon, h.lat]) : undefined;
    // bm25 is negative-is-better; log distance so 1 km vs 2 km matters more than 80 vs 81 km.
    const proximity = d === undefined ? 0 : Math.log10(1 + d / 100);
    return { hit: { ...h, distance: d } as RankedHit, score: h.rank + proximity * 1.5 - KIND_BONUS[h.kind] };
  });
  scored.sort((a, b) => a.score - b.score);
  const out: RankedHit[] = [];
  for (const { hit } of scored) {
    const dup = out.some((o) => o.kind === hit.kind && o.name === hit.name && o.address === hit.address
      && distance([o.lon, o.lat], [hit.lon, hit.lat]) < 3000);
    if (!dup) out.push(hit);
    if (out.length >= limit) break;
  }
  return out;
}

export const SEARCH_SQL = `
  SELECT f.id, f.kind, f.category, f.name, f.address, f.city, f.lat, f.lon, bm25(feature_fts, 4.0, 3.0, 1.0) AS rank
  FROM feature_fts JOIN feature f ON f.id = feature_fts.rowid
  WHERE feature_fts MATCH ?
  ORDER BY rank
  LIMIT 300`;
