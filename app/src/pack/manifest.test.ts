import { describe, expect, it } from 'vitest';
import { rankByPoint, validateManifest } from './manifest';
import { ensureOutlines, setOutlinesForTest } from './outlines';

const good = () => ({
  formatVersion: 1, id: 'us-md', name: 'Maryland', version: '2026-11-29T22:09Z', bbox: [-79.5, 37.9, -75, 39.8],
  attribution: '© OpenStreetMap contributors',
  files: [
    { name: 'map.pmtiles', size: 300_000_000, sha256: 'a'.repeat(64), parts: ['map.pmtiles.part000', 'map.pmtiles.part001'] },
    { name: 'search.sqlite', size: 10, sha256: 'b'.repeat(64), download: { name: 'search.sqlite.gz', size: 5, encoding: 'gzip' } },
    { name: 'route.graph', size: 10, sha256: 'c'.repeat(64) },
  ],
});

describe('validateManifest', () => {
  it('accepts a real-shaped manifest', () => expect(validateManifest(good(), 'us-md').id).toBe('us-md'));
  it('rejects a manifest for another state', () => expect(() => validateManifest(good(), 'us-va')).toThrow(/expected us-va/));
  it('rejects path tricks in file and part names', () => {
    const m = good();
    (m.files[0] as { parts: string[] }).parts = ['../../evil.part000'];
    expect(() => validateManifest(m)).toThrow(/bad parts/);
    const n = good();
    n.files[2].name = '../route.graph';
    expect(() => validateManifest(n)).toThrow(/unknown/);
  });
  it('rejects a version that would break the folder name', () => {
    const m = good();
    m.version = '2026/../x';
    expect(() => validateManifest(m)).toThrow(/bad version/);
  });
  it('rejects absurd sizes and bad checksums', () => {
    const m = good();
    m.files[2].size = 1e12;
    expect(() => validateManifest(m)).toThrow(/bad size/);
    const n = good();
    n.files[1].sha256 = 'xyz';
    expect(() => validateManifest(n)).toThrow(/bad checksum/);
  });
});

describe('rankByPoint (which state is on screen)', () => {
  // Real pack boxes: they overlap heavily around the Chesapeake.
  const boxes: Record<string, [number, number, number, number]> = {
    'us-md': [-79.5369, 37.837, -74.9371, 39.7713], 'us-va': [-83.7244, 36.491, -75.117, 39.5156],
    'us-dc': [-77.169, 38.7417, -76.8594, 39.046], 'us-de': [-75.839, 38.4013, -74.935, 39.8881],
    'us-wv': [-82.6938, 37.1515, -77.6706, 40.6887],
  };
  const ids = Object.keys(boxes);
  const at = (lon: number, lat: number) => rankByPoint(ids, (id) => ({ ...good(), id, bbox: boxes[id] }) as never, lon, lat)[0];
  const center = (id: string) => [(boxes[id][0] + boxes[id][2]) / 2, (boxes[id][1] + boxes[id][3]) / 2] as const;

  it('after jumping to a state, its own center reads as that state (Virginia was read as Maryland)', () => {
    for (const id of ids) expect(at(...center(id))).toBe(id);
  });
  it('picks the right state for real places (with the real state outlines)', async () => {
    await ensureOutlines();
    expect(at(-76.61, 39.29)).toBe('us-md'); // Baltimore
    expect(at(-77.43, 37.54)).toBe('us-va'); // Richmond
    expect(at(-77.04, 38.9)).toBe('us-dc'); // White House: D.C. sits wholly inside bigger boxes
    expect(at(-75.52, 39.16)).toBe('us-de'); // Dover
    expect(at(-81.63, 38.35)).toBe('us-wv'); // Charleston WV
  });
  it('without outlines, the box guess still fixes the Virginia/Maryland mix-up', () => {
    setOutlinesForTest(null);
    expect(at(...center('us-va'))).toBe('us-va');
    expect(at(-76.61, 39.29)).toBe('us-md');
  });
  it('a state whose outline excludes the point does not count, even inside its box', async () => {
    setOutlinesForTest(null);
    await ensureOutlines();
    // Central Virginia is inside Maryland's box but nowhere near Maryland.
    expect(rankByPoint(['us-md'], (id) => ({ ...good(), id, bbox: boxes[id] }) as never, -79.0, 38.0)).toEqual([]);
  });
  it('returns nothing outside every box', () => {
    expect(at(-100, 40)).toBeUndefined();
  });
});
