/**
 * One-tap map updates. When online, the app asks the pack server for the region's latest
 * manifest; if it is newer, an "Update" bar appears. Updating downloads into a new folder
 * while the current map keeps working, verifies every checksum, switches over, and only
 * then deletes the old version (packStore.install). Nothing to delete by hand.
 */
import { useApp } from '../store/appStore';
import { blockedByWifiOnly, catalogEntry, fetchLatestManifest, installErrorText, installPack } from './packActions';

export async function checkPackUpdate(): Promise<'available' | 'current' | 'offline'> {
  const { pack, set } = useApp.getState();
  if (pack.status !== 'ready') return 'current';
  const entry = catalogEntry(pack.manifest.id);
  const latest = entry ? await fetchLatestManifest(entry) : null;
  if (!latest) return 'offline';
  if (latest.version > pack.manifest.version) {
    set({ packUpdate: { status: 'available', manifest: latest } });
    return 'available';
  }
  set({ packUpdate: null });
  return 'current';
}

export async function runPackUpdate(): Promise<void> {
  const { pack, set } = useApp.getState();
  const entry = pack.status === 'ready' ? catalogEntry(pack.manifest.id) : undefined;
  if (!entry) return;
  if (blockedByWifiOnly()) return set({ packUpdate: { status: 'wifi' } });
  try {
    set({ packUpdate: { status: 'updating', percent: 0 } });
    await installPack(entry, (_f, percent) => set({ packUpdate: { status: 'updating', percent } }));
    set({ packUpdate: { status: 'done' } });
  } catch (err) {
    set({ packUpdate: { status: 'error', error: installErrorText(err) } });
  }
}
