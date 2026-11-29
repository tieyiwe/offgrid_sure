/**
 * Routing spike benchmark on a real pack (run: npm run bench). Skipped unless BENCH=1.
 * Measures graph load time, memory, and route time for random point pairs ~5-60 km apart
 * (SPEC target: < 2 s for 50 km). Single-threaded Node on this machine; phones are ~3-6x slower.
 */
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { RoutingEngine } from '../src/routing/engine';
import { distance, type LonLat } from '../src/routing/geo';
import type { TravelMode } from '../src/routing/snap';

const PACK = resolve(import.meta.dirname, '../../packs', process.env.PACK ?? 'us-md');
const run = process.env.BENCH === '1' && existsSync(`${PACK}/route.graph`);

/** Deterministic PRNG so runs are comparable. */
function rng(seed: number) {
  return () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

const pct = (xs: number[], p: number) => xs.slice().sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(p * xs.length))];

describe.skipIf(!run)('routing benchmark (Maryland)', () => {
  it('meets the 2 s / 50 km target', () => {
    const t0 = performance.now();
    const buf = readFileSync(`${PACK}/route.graph`);
    const engine = new RoutingEngine(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
    const loadMs = performance.now() - t0;
    const heapMb = process.memoryUsage().heapUsed / 1e6;
    const g = engine.graph;
    const rand = rng(42);
    const node = (): LonLat => {
      const n = Math.floor(rand() * g.nodeCount);
      return [g.nodeLon[n] / 1e6, g.nodeLat[n] / 1e6];
    };

    for (const mode of ['drive', 'walk'] as TravelMode[]) {
      const times: number[] = [];
      const dists: number[] = [];
      let failures = 0;
      const [minKm, maxKm] = mode === 'drive' ? [40, 60] : [3, 8];
      while (times.length < 40) {
        const a = node();
        const b = node();
        const km = distance(a, b) / 1000;
        if (km < minKm || km > maxKm) continue;
        const r = engine.route({ from: a, to: b, mode });
        if (!r.ok) {
          failures++;
          if (failures > 40) break;
          continue;
        }
        times.push(r.computeMs);
        dists.push(r.distance / 1000);
      }
      console.log(
        `${mode}: ${times.length} routes, straight-line ${minKm}-${maxKm} km, road avg ${(dists.reduce((s, x) => s + x, 0) / dists.length).toFixed(1)} km; ` +
          `p50 ${pct(times, 0.5).toFixed(0)} ms, p95 ${pct(times, 0.95).toFixed(0)} ms, max ${Math.max(...times).toFixed(0)} ms; unreachable pairs ${failures}`,
      );
      if (mode === 'drive') expect(pct(times, 0.95)).toBeLessThan(2000);
    }
    console.log(`graph: ${g.nodeCount} nodes, ${g.segCount} segments, file ${(buf.byteLength / 1e6).toFixed(0)} MB; load+index ${loadMs.toFixed(0)} ms; heap ${heapMb.toFixed(0)} MB`);
  }, 300_000);
});
