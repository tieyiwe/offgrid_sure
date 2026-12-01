import { describe, expect, it } from 'vitest';
import { validateManifest } from './manifest';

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
