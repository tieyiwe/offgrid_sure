/// <reference lib="webworker" />
/**
 * Search worker: SQLite (official WASM build, FTS5) on the OPFS "SAH pool" VFS, so the
 * database is read from device storage page by page instead of being loaded into RAM.
 */
import sqlite3InitModule, { type Database, type SAHPoolUtil } from '@sqlite.org/sqlite-wasm';
import { serve } from '../lib/rpc';
import type { LonLat } from '../routing/geo';
import { rankHits, SEARCH_SQL, type SearchHit, toFtsQuery } from './query';

let pool: Promise<SAHPoolUtil> | null = null;
let db: Database | null = null;
let openKey: string | null = null;

/** One shared init: two concurrent installs of the VFS would fight over the OPFS file locks. */
function getPool(): Promise<SAHPoolUtil> {
  pool ??= sqlite3InitModule().then((sqlite3) =>
    sqlite3.installOpfsSAHPoolVfs({ name: 'offgridsure-search', initialCapacity: 4 }));
  return pool;
}

const dbName = (packId: string) => `/${packId}.sqlite`;

export const handlers = {
  /** Copies a downloaded search.sqlite into the VFS pool. Streams, so large files are fine. */
  async install({ packId, file }: { packId: string; file: Blob }) {
    const p = await getPool();
    db?.close();
    db = null;
    openKey = null;
    const reader = file.stream().getReader();
    await p.importDb(dbName(packId), async () => {
      const { value, done } = await reader.read();
      return done ? undefined : value;
    });
    return true;
  },
  async open(packId: string) {
    const p = await getPool();
    if (openKey !== packId) {
      db?.close();
      db = new p.OpfsSAHPoolDb(dbName(packId));
      openKey = packId;
    }
    const count = db!.selectValue('SELECT count(*) FROM feature') as number;
    return { features: count };
  },
  async remove(packId: string) {
    const p = await getPool();
    db?.close();
    db = null;
    openKey = null;
    return p.unlink(dbName(packId));
  },
  search({ text, near }: { text: string; near: LonLat | null }) {
    if (!db) throw new Error('Search database not open');
    const t0 = performance.now();
    const match = toFtsQuery(text);
    if (!match) return { hits: [], ms: 0 };
    const rows = db.selectObjects(SEARCH_SQL, [match]) as unknown as SearchHit[];
    return { hits: rankHits(rows, near), ms: performance.now() - t0 };
  },
};

serve(handlers);
