/** Pack lifecycle used by the install screen and the Packs tab: install/update, open, delete. */
import { showPlaces } from '../map/mapController';
import { registerPmtiles } from '../map/pmtilesFile';
import { chooseDestination } from './actions';
import { CATALOG, type CatalogEntry } from '../pack/config';
import type { PackManifest } from '../pack/manifest';
import { type InstalledPack, NotEnoughSpaceError, packStore } from '../pack/packStore';
import i18n from '../i18n';
import { formatBytes } from './format';
import { routing } from '../routing/routingClient';
import { search } from '../search/searchClient';
import { useApp } from '../store/appStore';

/** Wires an installed pack into the map, search and routing workers. */
export async function openPack(pack: InstalledPack): Promise<void> {
  const tilesKey = registerPmtiles(pack.key, pack.tiles);
  const graphBuffer = await pack.graph.arrayBuffer();
  await Promise.all([routing.load(graphBuffer), search.open(pack.key)]);
  // Help places on the map; tap one to route there.
  void search.mapPlaces().then((places) => showPlaces(places, (p) => chooseDestination({
    name: p.name, subtitle: p.details || i18n.t(`help.cat.${p.category}`), point: p.point,
  }))).catch(() => undefined);
  useApp.getState().set({ pack: { status: 'ready', manifest: pack.manifest, tilesKey } });
}

/** On a metered (cellular) connection, when the user asked for Wi-Fi-only downloads. */
export function blockedByWifiOnly(): boolean {
  const conn = (navigator as Navigator & { connection?: { type?: string } }).connection;
  return useApp.getState().profile.wifiOnly && conn?.type === 'cellular';
}

/**
 * Downloads + verifies a pack (first install or update) and switches to it. The old version
 * keeps working until the new one is fully verified (packStore.install is atomic).
 */
export async function installPack(entry: CatalogEntry, onPercent?: (file: string, percent: number) => void): Promise<void> {
  void packStore.requestPersistence();
  const pack = await packStore.install(entry.baseUrl, ({ file, overall }) => onPercent?.(file, Math.floor(overall * 100)));
  await openPack(pack);
}

/** User-facing message for an install/update failure. */
export function installErrorText(err: unknown): string {
  if (err instanceof NotEnoughSpaceError) {
    return i18n.t('install.noSpace', { needed: formatBytes(err.needed), free: formatBytes(Math.max(0, err.free)) });
  }
  return err instanceof Error ? err.message : String(err);
}

/** Catalog entry for an installed region id. */
export const catalogEntry = (id: string): CatalogEntry | undefined => CATALOG.find((c) => c.id === id);

/** The manifest currently offered by the pack server, or null when offline / unreachable. */
export async function fetchLatestManifest(entry: CatalogEntry): Promise<PackManifest | null> {
  try {
    const res = await fetch(`${entry.baseUrl}manifest.json`, { cache: 'no-store' });
    return res.ok ? ((await res.json()) as PackManifest) : null;
  } catch {
    return null;
  }
}

export async function deletePack(id: string): Promise<void> {
  await packStore.remove(id);
  location.reload(); // simplest way to drop the map, workers and caches cleanly
}
