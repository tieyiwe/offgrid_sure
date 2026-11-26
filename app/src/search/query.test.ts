import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { fixturePackDir, gridPoint } from '../../tests/fixturePack';
import { rankHits, SEARCH_SQL, type SearchHit, toFtsQuery } from './query';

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
