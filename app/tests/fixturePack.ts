/** Builds the test pack from tests/fixtures/grid.osm with the real pipeline (python3 + pyosmium). */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

let dir: string | null = null;

export function fixturePackDir(): string {
  if (!dir) {
    dir = mkdtempSync(join(tmpdir(), 'ogs-pack-'));
    const root = resolve(import.meta.dirname, '../..');
    execFileSync('python3', [join(root, 'pipeline/osm_extract.py'), join(import.meta.dirname, 'fixtures/grid.osm'), dir]);
  }
  return dir;
}

export function fixtureGraph(): ArrayBuffer {
  const buf = readFileSync(join(fixturePackDir(), 'route.graph'));
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
}

/** Grid node (row, col) -> [lon, lat], matching the fixture generator. */
export const gridPoint = (r: number, c: number): [number, number] => [-76 + c * 0.001, 39 + r * 0.001];
