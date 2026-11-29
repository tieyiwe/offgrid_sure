import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { fixturePackDir, gridPoint } from '../../tests/fixturePack';
import { buildFtsQuery, correctToken, correctTokens, editDistance, rankHits, SEARCH_SQL, type SearchHit, searchSql, toFtsQuery, tokenize, type Vocabulary } from './query';

describe('toFtsQuery', () => {
  it('prefix-matches the last token and expands abbreviations', () => {
    expect(toFtsQuery('12 main st')).toBe('"12"* AND "main" AND ("st"* OR "street")');
  });
  it('strips punctuation and accents so user input cannot break FTS syntax', () => {
    expect(toFtsQuery('Hôpital "St-Joseph" OR *')).toBe('"hopital" AND ("st"* OR "street") AND "joseph" AND "or"*');
  });
  it('returns null for empty input', () => {
    expect(toFtsQuery('  ,. ')).toBeNull();
  });
});

describe('search database (built by the Python pipeline)', () => {
  const db = new DatabaseSync(join(fixturePackDir(), 'search.sqlite'), { readOnly: true });
  const run = (text: string) => rankHits(db.prepare(SEARCH_SQL).all(toFtsQuery(text)) as unknown as SearchHit[], gridPoint(0, 0));

  it('finds an emergency POI by partial name', () => {
    const [top] = run('general hosp');
    expect(top).toMatchObject({ kind: 'poi', category: 'hospital', name: 'Test General Hospital' });
  });
  it('finds an address with an abbreviated street type', () => {
    expect(run('12 main st')[0]).toMatchObject({ kind: 'address', address: '12 Main Street' });
  });
  it('finds streets and towns', () => {
    expect(run('second').map((h) => h.name)).toContain('Second Street');
    expect(run('testv')[0]).toMatchObject({ kind: 'place', name: 'Testville' });
  });
  it('sorts by distance when relevance ties', () => {
    const hits = run('street');
    expect(hits[0].distance).toBeLessThanOrEqual(hits[hits.length - 1].distance!);
  });
});

describe('typo tolerance', () => {
  const vocab: Vocabulary = { terms: ['avenue', 'hopkins', 'hospital', 'johns', 'main', 'street'], docs: Uint32Array.from([9, 3, 5, 3, 7, 20]) };

  it('measures edit distance with swaps', () => {
    expect(editDistance('hopkins', 'hopkns', 2)).toBe(1);
    expect(editDistance('street', 'stret', 2)).toBe(1);
    expect(editDistance('hospital', 'hosiptal', 2)).toBe(1); // adjacent swap
    expect(editDistance('main', 'avenue', 2)).toBe(3);
  });

  it('corrects misspelled words but leaves numbers and known words alone', () => {
    expect(correctToken(vocab, 'hopkns')).toBe('hopkins');
    expect(correctToken(vocab, '123')).toBeNull();
    expect(correctTokens(vocab, ['123', 'main', 'stret'])).toEqual(['123', 'main', 'street']);
    expect(correctTokens(vocab, ['johns', 'hop'])).toBeNull(); // "hop" is a prefix of a real word
  });

  it('builds any-word queries for close matches', () => {
    expect(buildFtsQuery(['johns', 'hopkins'], true)).toBe('"johns" OR "hopkins"*');
  });
});

describe('typo-tolerant search on the pipeline database', () => {
  const db = new DatabaseSync(join(fixturePackDir(), 'search.sqlite'));
  db.exec('CREATE VIRTUAL TABLE IF NOT EXISTS temp.vocab USING fts5vocab(main, feature_fts, row)');
  const rows = db.prepare('SELECT term, doc FROM temp.vocab ORDER BY term').all() as { term: string; doc: number }[];
  const vocab: Vocabulary = { terms: rows.map((r) => r.term), docs: Uint32Array.from(rows, (r) => r.doc) };
  const run = (tokens: string[]) => db.prepare(SEARCH_SQL).all(buildFtsQuery(tokens)) as unknown as SearchHit[];

  it('finds the hospital despite two typos', () => {
    const tokens = tokenize('tset generl hospital');
    expect(run(tokens)).toHaveLength(0);
    const fixed = correctTokens(vocab, tokens)!;
    expect(fixed).toEqual(['test', 'general', 'hospital']);
    expect(run(fixed)[0]).toMatchObject({ name: 'Test General Hospital' });
  });
});

describe('EV charging stations (pipeline + search)', () => {
  const db = new DatabaseSync(join(fixturePackDir(), 'search.sqlite'), { readOnly: true });
  const run = (text: string) => rankHits(db.prepare(searchSql(true)).all(toFtsQuery(text)) as unknown as SearchHit[], gridPoint(0, 0));

  it('names unnamed stations after their operator and lists chargers and plugs', () => {
    const [hit] = run('chargepoint');
    expect(hit).toMatchObject({ category: 'charging', name: 'ChargePoint' });
    expect(hit.details).toBe('EV charging · ChargePoint · 4 chargers · CCS, J1772');
  });

  it('finds stations by "ev charging", network and plug type', () => {
    expect(run('ev charging').map((h) => h.name).sort()).toEqual(['ChargePoint', 'Testville Supercharger']);
    expect(run('tesla')[0]).toMatchObject({ name: 'Testville Supercharger' });
    expect(run('ccs')[0]).toMatchObject({ name: 'ChargePoint' });
  });
});

describe('ranking', () => {
  const hit = (id: number, name: string, rank: number, lon: number): SearchHit =>
    ({ id, kind: 'poi', category: 'shop', name, address: '', city: '', lat: 39, lon, rank });
  it('puts the nearest of several equally good matches first', () => {
    const hits = [hit(1, 'Walmart', -6.0, -76.5), hit(2, 'Walmart Supercenter', -5.4, -76.0)];
    expect(rankHits(hits, [-76.01, 39])[0].id).toBe(2); // 1 km away beats 43 km away
  });
  it('still prefers a much better text match', () => {
    const hits = [hit(1, 'Johns Hopkins Hospital', -14, -76.3), hit(2, 'Hopkins Road', -4, -76.0)];
    expect(rankHits(hits, [-76.01, 39])[0].id).toBe(1);
  });
});
