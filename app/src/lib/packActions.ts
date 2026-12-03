/** Pack lifecycle used by the install screen and the Packs tab: install/update, open, delete. */
import { addRegionToMap, removeRegionFromMap, showPlaces } from '../map/mapController';
import { registerPmtiles } from '../map/pmtilesFile';
import { chooseDestination } from './actions';
import { CATALOG, type CatalogEntry } from '../pack/config';
import { type PackManifest, validateManifest } from '../pack/manifest';
import { type InstalledPack, NotEnoughSpaceError, packStore } from '../pack/packStore';
import i18n from '../i18n';
import { canDownload, claimState, currentLicense, dropLicense, licenseToken, PAYMENTS_ON, refreshLicense, setPendingState } from './billing';
import { formatBytes } from './format';
import { routing } from '../routing/routingClient';
import { search } from '../search/searchClient';
import { type Region, useApp } from '../store/appStore';

/** Downloads in progress on this phone (the license key is refreshed only when none is). */
let installsRunning = 0;

/** Help places of all installed states on the map; tap one to route there. */
function refreshPlaces(): void {
  void search.mapPlaces().then((places) => showPlaces(places, (p) => chooseDestination({
    name: p.name, subtitle: p.details || i18n.t(`help.cat.${p.category}`), point: p.point,
  }))).catch(() => undefined);
}

const currentRegions = (): Region[] => {
  const pack = useApp.getState().pack;
  return pack.status === 'ready' ? pack.regions : [];
};

/**
 * Adds an installed state to the map and search (or swaps in its new version after an
 * update). Its road graph is loaded later, only when a route needs it.
 */
export async function openPack(pack: InstalledPack): Promise<void> {
  const tilesKey = registerPmtiles(pack.key, pack.tiles);
  await search.open(pack.key);
  const region: Region = { manifest: pack.manifest, tilesKey, key: pack.key, graph: pack.graph };
  const previous = currentRegions().find((r) => r.manifest.id === region.manifest.id);
  useApp.getState().set({ pack: { status: 'ready', regions: [...currentRegions().filter((r) => r !== previous), region] } });
  addRegionToMap(region.manifest.id, tilesKey);
  if (previous && previous.key !== region.key) await routing.forget(previous.key);
  refreshPlaces();
}

/**
 * Downloads + verifies a pack (first install or update) and switches to it. The old version
 * keeps working until the new one is fully verified (packStore.install is atomic).
 */
export async function installPack(entry: CatalogEntry, onPercent?: (file: string, percent: number) => void): Promise<void> {
  void packStore.requestPersistence();
  // Paid maps (off until launch): the plan must cover this state; a 1- or 5-map plan claims it now.
  const allowed = canDownload(entry.id);
  if (allowed !== 'ok') {
    // People pick their state first, then the plan: the plans screen names the state, and after
    // checkout the download starts by itself (see resumePendingDownload).
    setPendingState(entry.id);
    useApp.getState().set({ plansOpen: true, plansFor: { id: entry.id, name: entry.name, full: allowed === 'full' } });
    throw new Error(allowed === 'buy' ? 'license-required' : 'plan-full');
  }
  try {
    // Only between downloads: a refresh retires the key a running download is using.
    if (installsRunning === 0) await refreshLicense();
    installsRunning++;
    try {
      await claimState(entry.id);
      if (PAYMENTS_ON) useApp.getState().set({ license: currentLicense() });
      const pack = await packStore.install(entry.baseUrl, ({ file, overall }) => onPercent?.(file, Math.floor(overall * 100)), entry.id,
        PAYMENTS_ON ? licenseToken() : null);
      await openPack(pack);
      await pack.retire?.(); // only now: the old version was still on screen until openPack switched
    } finally {
      installsRunning--;
    }
  } catch (err) {
    // The plan was moved to another phone, a copy of this phone's data took its place, or it was
    // refunded: forget it here; maps on the phone stay.
    if (err instanceof Error && (err.message === 'device-removed' || err.message === 'revoked')) {
      dropLicense();
      useApp.getState().set({ license: null });
    }
    throw err;
  }
}

/** User-facing message for an install/update failure. */
export function installErrorText(err: unknown): string {
  if (err instanceof NotEnoughSpaceError) {
    return i18n.t('install.noSpace', { needed: formatBytes(err.needed), free: formatBytes(Math.max(0, err.free)) });
  }
  if (err instanceof Error && ['license-required', 'license-expired', 'plan-full', 'device-removed', 'revoked', 'not-in-plan'].includes(err.message)) {
    return i18n.t(`billing.${err.message}`);
  }
  return err instanceof Error ? err.message : String(err);
}

/** Catalog entry for an installed region id. */
export const catalogEntry = (id: string): CatalogEntry | undefined => CATALOG.find((c) => c.id === id);

/** The manifest currently offered by the pack server, or null when offline / unreachable. */
export async function fetchLatestManifest(entry: CatalogEntry): Promise<PackManifest | null> {
  try {
    const res = await fetch(`${entry.baseUrl}manifest.json`, { cache: 'no-store' });
    return res.ok ? validateManifest(await res.json(), entry.id) : null;
  } catch {
    return null;
  }
}

/** Deletes one state from the phone: files, search data, map layers and road graph. */
export async function deletePack(id: string): Promise<void> {
  const region = currentRegions().find((r) => r.manifest.id === id);
  await packStore.remove(id);
  if (region) await routing.forget(region.key);
  removeRegionFromMap(id);
  const left = currentRegions().filter((r) => r.manifest.id !== id);
  useApp.getState().set({ pack: left.length ? { status: 'ready', regions: left } : { status: 'missing' } });
  refreshPlaces();
}
