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
  /** Extra facts, e.g. EV charging network, chargers and plugs ('' if none). */
  details?: string;
  /** FTS5 bm25 score (lower is better). */
  rank: number;
}

export interface RankedHit extends SearchHit {
  /** Nearest town/neighbourhood, to tell apart places with the same name (e.g. a chain store). */
  locality?: string;
  /** Metres from the reference point, when one is given. */
  distance?: number;
}

/** Common US/FR street-type abbreviations people type, mapped to the full OSM spelling. */
const SYNONYMS: Record<string, string> = {
  st: 'street', ave: 'avenue', av: 'avenue', rd: 'road', dr: 'drive', blvd: 'boulevard', ln: 'lane',
  ct: 'court', pl: 'place', hwy: 'highway', pkwy: 'parkway', cir: 'circle', ter: 'terrace', sq: 'square',
  n: 'north', s: 'south', e: 'east', w: 'west', mt: 'mount', ft: 'fort', hosp: 'hospital',
  ev: 'charging', charger: 'charging', chargers: 'charging', tesla: 'nacs',
};

/** Lower-case, accent-free word tokens (max 8). */
export function tokenize(input: string): string[] {
  return input
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .slice(0, 8);
}

/**
 * Tokens -> FTS5 MATCH expression. Returns null when there is nothing searchable.
 * `any` joins with OR instead of AND (used for "close matches" when nothing matches all words).
 */
export function buildFtsQuery(tokens: string[], any = false): string | null {
  if (tokens.length === 0) return null;
  const parts = tokens.map((t, i) => {
    const isLast = i === tokens.length - 1;
    const syn = SYNONYMS[t];
    // Prefix-match the token the user is still typing; whole words otherwise (much faster).
    const term = isLast || t.length < 3 ? `"${t}"*` : `"${t}"`;
    return syn ? `(${term} OR "${syn}")` : term;
  });
  return parts.join(any ? ' OR ' : ' AND ');
}

/** Free text -> FTS5 MATCH expression. Returns null when there is nothing searchable. */
export function toFtsQuery(input: string): string | null {
  return buildFtsQuery(tokenize(input));
}

// ---------------------------------------------------------------------------
// Typo tolerance: when nothing matches, words not found in the index are replaced with
// the closest indexed word (edit distance 1 for short words, 2 for longer ones).
// ---------------------------------------------------------------------------

/** Sorted index vocabulary with document counts (from SQLite's fts5vocab). */
export interface Vocabulary {
  terms: string[];
  docs: Uint32Array;
}

/** Optimal string alignment distance (Levenshtein + adjacent swaps), stopping early past `max`. */
export function editDistance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const rows = a.length + 1;
  const cols = b.length + 1;
  const d: number[][] = Array.from({ length: rows }, (_, i) => [i, ...new Array<number>(b.length).fill(0)]);
  for (let j = 1; j < cols; j++) d[0][j] = j;
  for (let i = 1; i < rows; i++) {
    let rowMin = Infinity;
    for (let j = 1; j < cols; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, d[i - 2][j - 2] + 1);
      d[i][j] = v;
      if (v < rowMin) rowMin = v;
    }
    if (rowMin > max) return max + 1;
  }
  return d[a.length][b.length];
}

function lowerBound(terms: string[], key: string): number {
  let lo = 0;
  let hi = terms.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (terms[mid] < key) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** Is `token` (or, for the word being typed, some indexed word starting with it) in the index? */
export function inVocabulary(v: Vocabulary, token: string, asPrefix: boolean): boolean {
  const i = lowerBound(v.terms, token);
  const t = v.terms[i];
  return t !== undefined && (t === token || (asPrefix && t.startsWith(token)));
}

/** Closest indexed word to `token`, preferring common words on ties; null if none is close. */
export function correctToken(v: Vocabulary, token: string): string | null {
  if (token.length < 3 || /^\d+$/.test(token)) return null; // house numbers and tiny words stay as typed
  const max = token.length <= 4 ? 1 : 2;
  let best: string | null = null;
  let bestDist = max + 1;
  let bestDocs = -1;
  for (let i = 0; i < v.terms.length; i++) {
    const term = v.terms[i];
    if (Math.abs(term.length - token.length) > max) continue;
    const dist = editDistance(token, term, max);
    if (dist < bestDist || (dist === bestDist && v.docs[i] > bestDocs)) {
      best = term;
      bestDist = dist;
      bestDocs = v.docs[i];
    }
  }
  return best;
}

/** Replaces unknown words with their closest indexed word. Returns null if nothing changed. */
export function correctTokens(v: Vocabulary, tokens: string[]): string[] | null {
  let changed = false;
  const out = tokens.map((t, i) => {
    if (SYNONYMS[t] || inVocabulary(v, t, i === tokens.length - 1)) return t;
    const fix = correctToken(v, t);
    if (fix && fix !== t) changed = true;
    return fix ?? t;
  });
  return changed ? out : null;
}

const KIND_BONUS: Record<FeatureKind, number> = { place: 3, poi: 2, street: 1, address: 1 };

/**
 * Re-rank SQLite hits: text relevance first, then nearness to `near` (user or map centre),
 * then feature kind. Also removes duplicate street rows that are close together.
 */
export function rankHits(hits: SearchHit[], near: LonLat | null, limit = 12): RankedHit[] {
  // Text relevance relative to the best match (bm25: lower is better), so results that match the
  // words about equally well (e.g. every "Walmart") are ordered by distance instead.
  const best = Math.min(...hits.map((h) => h.rank));
  const scored = hits.map((h) => {
    const d = near ? distance(near, [h.lon, h.lat]) : undefined;
    // Log distance: 1 vs 3 km matters more than 80 vs 82 km.
    const proximity = d === undefined ? 0 : Math.log10(1 + d / 100);
    return { hit: { ...h, distance: d } as RankedHit, score: (h.rank - best) * 0.6 + proximity * 2.5 - KIND_BONUS[h.kind] };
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

/** Search query; packs built before Dec 2026 have no `details` column. */
export function searchSql(hasDetails: boolean): string {
  return `
  SELECT f.id, f.kind, f.category, f.name, f.address, f.city, f.lat, f.lon,${hasDetails ? ' f.details,' : ''} bm25(feature_fts, 4.0, 3.0, 1.0, 2.0) AS rank
  FROM feature_fts JOIN feature f ON f.id = feature_fts.rowid
  WHERE feature_fts MATCH ?
  ORDER BY rank
  LIMIT 300`;
}

export const SEARCH_SQL = searchSql(false);
