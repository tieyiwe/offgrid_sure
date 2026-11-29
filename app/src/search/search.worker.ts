/// <reference lib="webworker" />
/**
 * Search worker: SQLite (official WASM build, FTS5) on the OPFS "SAH pool" VFS, so the
 * database is read from device storage page by page instead of being loaded into RAM.
 */
import sqlite3InitModule, { type Database, type SAHPoolUtil } from '@sqlite.org/sqlite-wasm';
import { createSHA256 } from 'hash-wasm';
import type { PackFile } from '../pack/manifest';
import { packFileChunks } from '../pack/resumable';
import { type Progress, serve } from '../lib/rpc';
import type { LonLat } from '../routing/geo';
import { distance } from '../routing/geo';
import { buildFtsQuery, correctTokens, rankHits, SEARCH_SQL, type SearchHit, tokenize, type Vocabulary } from './query';

let pool: Promise<SAHPoolUtil> | null = null;
let db: Database | null = null;
let openKey: string | null = null;
let vocab: Vocabulary | null = null;
let hasPhone = false;

/** Index vocabulary for typo correction, loaded on first need (~80k words for a state). */
function vocabulary(): Vocabulary {
  if (!vocab) {
    db!.exec('CREATE VIRTUAL TABLE IF NOT EXISTS temp.vocab USING fts5vocab(main, feature_fts, row)');
    const rows = db!.selectArrays('SELECT term, doc FROM temp.vocab ORDER BY term') as [string, number][];
    vocab = { terms: rows.map((r) => r[0]), docs: Uint32Array.from(rows, (r) => r[1]) };
  }
  return vocab;
}

function run(tokens: string[], any = false): SearchHit[] {
  const match = buildFtsQuery(tokens, any);
  return match ? (db!.selectObjects(SEARCH_SQL, [match]) as unknown as SearchHit[]) : [];
}

/** Help categories as stored by the pipeline (osm_extract.emergency_category). */
export type HelpCategory = 'hospital' | 'clinic' | 'pharmacy' | 'shelter' | 'water' | 'fuel' | 'police' | 'fire';

export interface HelpPlace extends SearchHit {
  phone: string;
  distance: number;
}

/** One shared init: two concurrent installs of the VFS would fight over the OPFS file locks. */
function getPool(): Promise<SAHPoolUtil> {
  pool ??= sqlite3InitModule().then((sqlite3) =>
    sqlite3.installOpfsSAHPoolVfs({ name: 'offgridsure-search', initialCapacity: 4 }));
  return pool;
}

const dbName = (packId: string) => `/${packId}.sqlite`;

export const handlers = {
  /**
   * Streams search.sqlite from the pack server straight into SQLite's on-device storage while
   * hashing it, so the file never exists twice on the device. A checksum mismatch removes it.
   */
  async install({ packId, base, file }: { packId: string; base: string; file: PackFile }, progress: Progress) {
    const p = await getPool();
    db?.close();
    db = null;
    openKey = null;
    const hasher = await createSHA256();
    hasher.init();
    // Compressed when offered; reconnects and resumes on a dropped connection.
    const chunks = packFileChunks(base, file, progress);
    await p.importDb(dbName(packId), async () => {
      const { value, done } = await chunks.next();
      if (done) return undefined;
      hasher.update(value);
      return value;
    });
    if (hasher.digest('hex') !== file.sha256) {
      p.unlink(dbName(packId));
      throw new Error('Checksum mismatch for search.sqlite');
    }
    return true;
  },
  async open(packId: string) {
    const p = await getPool();
    if (openKey !== packId) {
      db?.close();
      db = new p.OpfsSAHPoolDb(dbName(packId));
      openKey = packId;
      vocab = null;
      // Packs built before phone numbers were added have no phone column.
      hasPhone = (db.selectArrays('PRAGMA table_info(feature)') as unknown[][]).some((c) => c[1] === 'phone');
    }
    const count = db!.selectValue('SELECT count(*) FROM feature') as number;
    return { features: count };
  },
  /** Removes search DBs not in `keep` (leftovers of interrupted installs). */
  async prune(keep: string[]) {
    const p = await getPool();
    const wanted = new Set(keep.map(dbName));
    for (const name of p.getFileNames()) if (!wanted.has(name) && name !== dbName(openKey ?? '')) p.unlink(name);
    return true;
  },
  async remove(packId: string) {
    const p = await getPool();
    db?.close();
    db = null;
    openKey = null;
    return p.unlink(dbName(packId));
  },
  /**
   * Offline search that forgives typos: exact words first; if nothing matches, unknown words
   * are corrected to the closest indexed word; if still nothing, any-word "close matches".
   */
  search({ text, near }: { text: string; near: LonLat | null }) {
    if (!db) throw new Error('Search database not open');
    const t0 = performance.now();
    const tokens = tokenize(text);
    const done = (rows: SearchHit[], extra: { corrected?: string; close?: boolean } = {}) =>
      ({ hits: rankHits(rows, near), ms: performance.now() - t0, ...extra });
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

  /** Nearest emergency places of the given categories, growing the search radius as needed. */
  nearby({ categories, near, limit = 25 }: { categories: HelpCategory[]; near: LonLat; limit?: number }) {
    if (!db) throw new Error('Search database not open');
    const cols = `id, kind, category, name, address, city, lat, lon${hasPhone ? ', phone' : ", '' AS phone"}`;
    const marks = categories.map(() => '?').join(',');
    let rows: HelpPlace[] = [];
    for (const km of [5, 20, 60, 200]) {
      const dLat = km / 111;
      const dLon = km / (111 * Math.cos((near[1] * Math.PI) / 180));
      rows = db.selectObjects(
        `SELECT ${cols} FROM feature WHERE category IN (${marks}) AND lat BETWEEN ? AND ? AND lon BETWEEN ? AND ?`,
        [...categories, near[1] - dLat, near[1] + dLat, near[0] - dLon, near[0] + dLon],
      ) as unknown as HelpPlace[];
      if (rows.length >= limit) break;
    }
    for (const r of rows) r.distance = distance(near, [r.lon, r.lat]);
    return rows.sort((a, b) => a.distance - b.distance).slice(0, limit);
  },
};

serve(handlers);
