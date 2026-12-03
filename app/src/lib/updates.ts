/**
 * One-tap map updates, per state. When online, the app asks the pack server for each
 * installed state's latest manifest; newer ones get an "Update" bar. Updating downloads into a
 * new folder while the current map keeps working, verifies every checksum, switches over, and
 * only then deletes the old version (packStore.install). Nothing to delete by hand.
 */
import { type PackUpdate, useApp } from '../store/appStore';
import { confirmDownload } from './dataPrompt';
import { catalogEntry, fetchLatestManifest, installErrorText, installPack } from './packActions';

function setUpdate(id: string, u: PackUpdate | null): void {
  const next = { ...useApp.getState().packUpdates };
  if (u) next[id] = u;
  else delete next[id];
  useApp.getState().set({ packUpdates: next });
}

/** Checks every installed state. */
export async function checkPackUpdate(): Promise<'available' | 'current' | 'offline'> {
  const { pack } = useApp.getState();
  if (pack.status !== 'ready') return 'current';
  let result: 'available' | 'current' | 'offline' = 'current';
  for (const r of pack.regions) {
    const entry = catalogEntry(r.manifest.id);
    const latest = entry ? await fetchLatestManifest(entry) : null;
    if (!latest) {
      result = result === 'available' ? result : 'offline';
      continue;
    }
    // While an update downloads, the installed manifest is still the old version: don't turn
    // its progress bar back into an "Update" button (a second tap would start a second,
    // concurrent install of the same state).
    const updating = useApp.getState().packUpdates[r.manifest.id]?.status === 'updating';
    if (latest.version > r.manifest.version) {
      if (!updating) setUpdate(r.manifest.id, { status: 'available', manifest: latest });
      result = 'available';
    } else if (!updating) {
      setUpdate(r.manifest.id, null);
    }
  }
  return result;
}

export async function runPackUpdate(id: string): Promise<void> {
  const entry = catalogEntry(id);
  if (!entry || useApp.getState().packUpdates[id]?.status === 'updating') return; // one at a time
  if (!(await confirmDownload())) return; // "Wait for Wi-Fi": the Update button stays
  try {
    setUpdate(id, { status: 'updating', percent: 0 });
    await installPack(entry, (_f, percent) => setUpdate(id, { status: 'updating', percent }));
    setUpdate(id, { status: 'done' });
  } catch (err) {
    setUpdate(id, { status: 'error', error: installErrorText(err) });
  }
}
