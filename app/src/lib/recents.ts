/**
 * Recently routed destinations, kept only on this device (SPEC: no personal data leaves it).
 * Phase 2 moves this into the on-device SQLite store with saved places.
 */
import type { LonLat } from '../routing/geo';

export interface Recent {
  name: string;
  subtitle: string;
  point: LonLat;
  usedAt: number;
}

const KEY = 'offgridsure.recents';
const MAX = 8;

export function loadRecents(): Recent[] {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as Recent[]).slice(0, MAX) : [];
  } catch {
    return [];
  }
}

function save(list: Recent[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    /* storage unavailable: recents just won't persist */
  }
}

/** Adds (or moves to the top) a destination; the same spot within ~30 m counts as one. */
export function addRecent(list: Recent[], r: Omit<Recent, 'usedAt'> & { private?: boolean }): Recent[] {
  if (r.private) return list; // home: kept behind the phone lock, not in the open recents list
  const same = (a: LonLat, b: LonLat) => Math.abs(a[0] - b[0]) < 0.0003 && Math.abs(a[1] - b[1]) < 0.0003;
  const next = [{ ...r, usedAt: Date.now() }, ...list.filter((x) => !same(x.point, r.point))].slice(0, MAX);
  save(next);
  return next;
}

export function clearRecents(): Recent[] {
  save([]);
  return [];
}
