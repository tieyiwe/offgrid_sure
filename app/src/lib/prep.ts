/**
 * Emergency Prep Mode actions that use the offline search and router. State, checks and the
 * supplies list live in prepState.ts (kept free of worker imports so the store can load it).
 */
import type { LonLat } from '../routing/geo';
import type { TravelMode } from '../routing/snap';
import { routing } from '../routing/routingClient';
import { search } from '../search/searchClient';
import type { Profile } from './profile';
import type { ReadyKind, ReadyRoute } from './prepState';

export * from './prepState';

/**
 * Finds and routes the nearest hospital and shelter (and home) from `from`, entirely offline.
 * Places that can't be routed (other state, island) are kept without distance so they still open.
 */
export async function buildReadyRoutes(from: LonLat, home: Profile['home'], mode: TravelMode = 'drive'): Promise<ReadyRoute[]> {
  const out: ReadyRoute[] = [];
  const targets: { kind: ReadyKind; name: string; point: LonLat }[] = [];
  for (const kind of ['hospital', 'shelter'] as const) {
    const [place] = await search.nearby({ categories: [kind], near: from, limit: 1 });
    if (place) targets.push({ kind, name: place.name || place.address, point: [place.lon, place.lat] });
  }
  if (home) targets.push({ kind: 'home', name: home.label, point: home.point });
  for (const t of targets) {
    const r = await routing.route({ from, to: t.point, mode }).catch(() => null);
    out.push({ ...t, distance: r?.ok ? r.distance : null, duration: r?.ok ? r.duration : null });
  }
  return out;
}

/** Battery level where the browser exposes it (Android Chrome); null elsewhere (iPhone). */
export async function readBattery(): Promise<{ level: number; charging: boolean } | null> {
  const nav = navigator as Navigator & { getBattery?: () => Promise<{ level: number; charging: boolean }> };
  try {
    const b = await nav.getBattery?.();
    return b ? { level: b.level, charging: b.charging } : null;
  } catch {
    return null;
  }
}
