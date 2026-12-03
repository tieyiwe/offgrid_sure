/// <reference lib="webworker" />
/**
 * Search worker: SQLite (official WASM build, FTS5) on the OPFS "SAH pool" VFS, so each
 * state's database is read from device storage page by page instead of being loaded into RAM.
 * Several states can be open at once; every query runs on all of them and the results merge.
 */
import sqlite3InitModule, { type Database, type SAHPoolUtil } from '@sqlite.org/sqlite-wasm';
import { createSHA256 } from 'hash-wasm';
import type { PackFile } from '../pack/manifest';
import { packFileChunks, setDownloadToken } from '../pack/resumable';
import { type Progress, serve } from '../lib/rpc';
import type { LonLat } from '../routing/geo';
import { distance } from '../routing/geo';
import { buildFtsQuery, correctTokens, type RankedHit, rankHits, type SearchHit, searchSql, tokenize, type Vocabulary } from './query';

/** Help categories as stored by the pipeline (osm_extract.emergency_category). */
export type HelpCategory = 'hospital' | 'clinic' | 'pharmacy' | 'shelter' | 'water' | 'fuel' | 'charging' | 'police' | 'fire';
export const HELP_CATEGORIES: HelpCategory[] = ['hospital', 'clinic', 'pharmacy', 'shelter', 'water', 'fuel', 'charging', 'police', 'fire'];

export interface HelpPlace extends SearchHit {
  phone: string;
  details: string;
  distance: number;
}

/** A help place drawn on the map. */
export interface MapPlace {
  id: number;
  category: HelpCategory;
  name: string;
  details: string;
  lon: number;
  lat: number;
}

interface OpenDb {
  db: Database;
  /** Offsets row ids so results from different states never collide. */
  idBase: number;
  hasPhone: boolean;
  hasDetails: boolean;
}

let pool: Promise<SAHPoolUtil> | null = null;
const open = new Map<string, OpenDb>();
let nextIdBase = 0;
let vocab: Vocabulary | null = null;
const localityCache = new Map<string, string>();

const dbName = (packId: string) => `/${packId}.sqlite`;
const all = () => [...open.values()];

/** One shared init: two concurrent installs of the VFS would fight over the OPFS file locks. */
function getPool(): Promise<SAHPoolUtil> {
  pool ??= sqlite3InitModule().then(async (sqlite3) => {
    const p = await sqlite3.installOpfsSAHPoolVfs({ name: 'offgridsure-search', initialCapacity: 4 });
    await p.reserveMinimumCapacity(24); // several states, each with a journal slot
    return p;
  });
  return pool;
}

/** Merged index vocabulary of all open states, for typo correction (loaded on first need). */
function vocabulary(): Vocabulary {
  if (!vocab) {
    const docs = new Map<string, number>();
    for (const { db } of all()) {
      db.exec('CREATE VIRTUAL TABLE IF NOT EXISTS temp.vocab USING fts5vocab(main, feature_fts, row)');
      for (const [term, doc] of db.selectArrays('SELECT term, doc FROM temp.vocab') as [string, number][]) {
        docs.set(term, (docs.get(term) ?? 0) + doc);
      }
    }
    const terms = [...docs.keys()].sort();
    vocab = { terms, docs: Uint32Array.from(terms, (t) => docs.get(t)!) };
  }
  return vocab;
}

const PLACE_TYPES = ['city', 'town', 'village', 'suburb', 'neighbourhood', 'quarter', 'hamlet', 'locality'];

/** Nearest named town/neighbourhood (within ~12 km), cached per ~1 km cell. */
function nearestLocality(lat: number, lon: number): string {
  const key = `${lat.toFixed(2)},${lon.toFixed(2)}`;
  const hit = localityCache.get(key);
  if (hit !== undefined) return hit;
  const d = 0.11;
  let best = '';
  let bestD = Infinity;
  for (const { db } of all()) {
    const rows = db.selectObjects(
      `SELECT name, lat, lon FROM feature WHERE category IN (${PLACE_TYPES.map(() => '?').join(',')})
         AND lat BETWEEN ? AND ? AND lon BETWEEN ? AND ?`,
      [...PLACE_TYPES, lat - d, lat + d, lon - d, lon + d],
    ) as { name: string; lat: number; lon: number }[];
    for (const r of rows) {
      const dist = distance([lon, lat], [r.lon, r.lat]);
      if (dist < bestD) [best, bestD] = [r.name, dist];
    }
  }
  localityCache.set(key, best);
  return best;
}

/** Adds the nearest town to results that have no town of their own. */
function withLocality(hits: RankedHit[]): RankedHit[] {
  return hits.map((h) => (h.city || h.kind === 'place' ? h : { ...h, locality: nearestLocality(h.lat, h.lon) }));
}

/** Runs an FTS query on every open state and merges the rows (ids made unique). */
function run(tokens: string[], any = false): SearchHit[] {
  const match = buildFtsQuery(tokens, any);
  if (!match) return [];
  return all().flatMap(({ db, idBase, hasDetails }) =>
    (db.selectObjects(searchSql(hasDetails), [match]) as unknown as SearchHit[]).map((r) => ({ ...r, id: r.id + idBase })));
}

/** Same place seen twice where two states' border buffers overlap. */
const placeKey = (name: string, lat: number, lon: number) => `${name}|${lat.toFixed(4)}|${lon.toFixed(4)}`;

export const handlers = {
  /**
   * Streams search.sqlite from the pack server straight into SQLite's on-device storage while
   * hashing it, so the file never exists twice on the device. A checksum mismatch removes it.
   */
  async install({ packId, base, file, token }: { packId: string; base: string; file: PackFile; token: string | null }, progress: Progress) {
    setDownloadToken(token);
    const p = await getPool();
    // The pool has a fixed number of file slots; with many states (an update briefly needs two, plus
    // journals) it fills up and importDb fails with "No available handles". Grow it first.
    if (Number(p.getCapacity()) - Number(p.getFileCount()) < 4) await p.addCapacity(8);
    const hasher = await createSHA256();
    hasher.init();
    // Compressed when offered; reconnects and resumes on a dropped connection.
    const chunks = packFileChunks(base, file, progress);
    // Hands SQLite ~4 MB at a time instead of each small network chunk (fewer, larger disk writes).
    const WRITE_BYTES = 4 << 20;
    await p.importDb(dbName(packId), async () => {
      const parts: Uint8Array[] = [];
      let bytes = 0;
      while (bytes < WRITE_BYTES) {
        const { value, done } = await chunks.next();
        if (done) break;
        hasher.update(value);
        parts.push(value);
        bytes += value.byteLength;
      }
      if (!bytes) return undefined;
      if (parts.length === 1) return parts[0];
      const buf = new Uint8Array(bytes);
      let at = 0;
      for (const c of parts) {
        buf.set(c, at);
        at += c.byteLength;
      }
      return buf;
    });
    if (hasher.digest('hex') !== file.sha256) {
      p.unlink(dbName(packId));
      throw new Error('Checksum mismatch for search.sqlite');
    }
    return true;
  },

  /** Opens a state's database (no-op if already open). */
  async open(packId: string) {
    const p = await getPool();
    if (!open.has(packId)) {
      const db = new p.OpfsSAHPoolDb(dbName(packId));
      // Packs built earlier may lack the phone / details columns.
      const cols = (db.selectArrays('PRAGMA table_info(feature)') as unknown[][]).map((c) => c[1]);
      open.set(packId, { db, idBase: (nextIdBase += 1_000_000_000), hasPhone: cols.includes('phone'), hasDetails: cols.includes('details') });
      vocab = null;
      localityCache.clear();
    }
    return { features: open.get(packId)!.db.selectValue('SELECT count(*) FROM feature') as number };
  },

  /** Closes and deletes a state's database. */
  async remove(packId: string) {
    const p = await getPool();
    open.get(packId)?.db.close();
    open.delete(packId);
    vocab = null;
    localityCache.clear();
    return p.unlink(dbName(packId));
  },

  /** Removes search DBs not in `keep` (leftovers of interrupted installs). */
  async prune(keep: string[]) {
    const p = await getPool();
    const wanted = new Set([...keep, ...open.keys()].map(dbName));
    for (const name of p.getFileNames()) if (!wanted.has(name)) p.unlink(name);
    return true;
  },

  /**
   * Offline search that forgives typos: exact words first; if nothing matches, unknown words
   * are corrected to the closest indexed word; if still nothing, any-word "close matches".
   */
  search({ text, near }: { text: string; near: LonLat | null }) {
    if (open.size === 0) throw new Error('Search database not open');
    const t0 = performance.now();
    const tokens = tokenize(text);
    const done = (rows: SearchHit[], extra: { corrected?: string; close?: boolean } = {}) =>
      ({ hits: withLocality(rankHits(rows, near)), ms: performance.now() - t0, ...extra });
    if (tokens.length === 0) return done([]);
    const exact = run(tokens);
    if (exact.length > 0) return done(exact);
    const fixed = correctTokens(vocabulary(), tokens);
    if (fixed) {
      const rows = run(fixed);
      if (rows.length > 0) return done(rows, { corrected: fixed.join(' ') });
    }
    const words = fixed ?? tokens;
    return words.length > 1 ? done(run(words, true), { close: true }) : done([]);
  },

  /** Every help place in the installed states, for the map layer. */
  mapPlaces(): MapPlace[] {
    const marks = HELP_CATEGORIES.map(() => '?').join(',');
    const seen = new Set<string>();
    const out: MapPlace[] = [];
    for (const { db, idBase, hasDetails } of all()) {
      const rows = db.selectObjects(
        `SELECT id, category, name, ${hasDetails ? 'details' : "'' AS details"}, lon, lat FROM feature WHERE kind = 'poi' AND category IN (${marks})`,
        HELP_CATEGORIES,
      ) as unknown as MapPlace[];
      for (const r of rows) {
        const k = placeKey(r.name, r.lat, r.lon);
        if (seen.has(k)) continue;
        seen.add(k);
        out.push({ ...r, id: r.id + idBase });
      }
    }
    return out;
  },

  /** Nearest emergency places of the given categories, growing the search radius as needed. */
  nearby({ categories, near, limit = 25 }: { categories: HelpCategory[]; near: LonLat; limit?: number }) {
    const marks = categories.map(() => '?').join(',');
    let rows: HelpPlace[] = [];
    for (const km of [5, 20, 60, 200]) {
      const dLat = km / 111;
      const dLon = km / (111 * Math.cos((near[1] * Math.PI) / 180));
      const seen = new Set<string>();
      rows = [];
      for (const { db, idBase, hasPhone, hasDetails } of all()) {
        const cols = `id, kind, category, name, address, city, lat, lon${hasPhone ? ', phone' : ", '' AS phone"}${hasDetails ? ', details' : ", '' AS details"}`;
        for (const r of db.selectObjects(
          `SELECT ${cols} FROM feature WHERE category IN (${marks}) AND lat BETWEEN ? AND ? AND lon BETWEEN ? AND ?`,
          [...categories, near[1] - dLat, near[1] + dLat, near[0] - dLon, near[0] + dLon],
        ) as unknown as HelpPlace[]) {
          const k = placeKey(r.name, r.lat, r.lon);
          if (!seen.has(k)) {
            seen.add(k);
            rows.push({ ...r, id: r.id + idBase });
          }
        }
      }
      if (rows.length >= limit) break;
    }
    for (const r of rows) r.distance = distance(near, [r.lon, r.lat]);
    return rows.sort((a, b) => a.distance - b.distance).slice(0, limit);
  },
};

serve(handlers);
