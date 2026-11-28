/**
 * Breadcrumb trail: while recording, GPS fixes are kept every ~15 m so the user can see the
 * path they took and backtrack along it, even off-road. Stored on the device only.
 */
import { distance, type LonLat } from '../routing/geo';
import { loadJson, saveJson } from './storage';

export interface Trail {
  recording: boolean;
  points: LonLat[];
  startedAt: number | null;
  /** Metres walked/driven so far. */
  length: number;
}

const MIN_STEP_M = 15;
const MAX_POINTS = 20_000; // ~300 km at 15 m spacing

export const EMPTY_TRAIL: Trail = { recording: false, points: [], startedAt: null, length: 0 };
export const loadTrail = (): Trail => loadJson('trail', EMPTY_TRAIL);
export const saveTrail = (t: Trail): void => saveJson('trail', t);

/** Returns the trail with `p` appended if it moved far enough, or the same object if not. */
export function addTrailPoint(t: Trail, p: LonLat): Trail {
  if (!t.recording) return t;
  const last = t.points[t.points.length - 1];
  const step = last ? distance(last, p) : 0;
  if (last && step < MIN_STEP_M) return t;
  const points = t.points.length >= MAX_POINTS ? [...t.points.slice(1), p] : [...t.points, p];
  return { ...t, points, length: t.length + step };
}
