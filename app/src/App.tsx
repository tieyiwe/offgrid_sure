/**
 * App shell. Boots the installed pack (tiles + search + routing, all on-device), then lays
 * out the always-mounted map with a phone bottom sheet or a tablet / landscape side panel.
 */
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { InstallScreen } from './components/InstallScreen';
import { MapButtons } from './components/MapButtons';
import { NavBar } from './components/NavBar';
import { NavCard } from './components/NavCard';
import { PanelContent } from './components/PanelContent';
import { SearchBar } from './components/SearchBar';
import { StatusPill } from './components/StatusPill';
import { useGeolocation } from './hooks/useGeolocation';
import { panelWidth, useLayout } from './hooks/useLayout';
import { chooseDestination } from './lib/actions';
import { MapView } from './map/MapView';
import { registerPmtiles } from './map/pmtilesFile';
import { DEFAULT_PACK } from './pack/config';
import { type InstalledPack, packStore } from './pack/packStore';
import { routing } from './routing/routingClient';
import { search } from './search/searchClient';
import { useApp } from './store/appStore';

/** Wires an installed pack into the map, search and routing workers. */
async function openPack(pack: InstalledPack): Promise<void> {
  const tilesKey = registerPmtiles(pack.key, pack.tiles);
  const graphBuffer = await pack.graph.arrayBuffer();
  await Promise.all([routing.load(graphBuffer), search.open(pack.key)]);
  useApp.getState().set({ pack: { status: 'ready', manifest: pack.manifest, tilesKey } });
}

const RAIL = 76;

/** Boot once per page, even if React runs the effect twice (StrictMode) or remounts. */
let boot: Promise<void> | null = null;
function bootOnce(): Promise<void> {
  boot ??= packStore.load(DEFAULT_PACK.id).then((p) => (p ? openPack(p) : useApp.getState().set({ pack: { status: 'missing' } })));
  return boot;
}

export default function App() {
  const { t } = useTranslation();
  const pack = useApp((s) => s.pack);
  const set = useApp((s) => s.set);
  const layout = useLayout();
  const navigating = useApp((s) => s.nav !== null);
  const [bearing, setBearing] = useState(0);
  useGeolocation();

  useEffect(() => {
    bootOnce().catch((err: unknown) => set({ pack: { status: 'error', error: String(err) } }));
  }, [set]);

  const install = useCallback(async () => {
    set({ pack: { status: 'installing', file: '', percent: 0 } });
    try {
      void packStore.requestPersistence();
      const p = await packStore.install(DEFAULT_PACK.baseUrl, ({ file, overall }) =>
        set({ pack: { status: 'installing', file, percent: Math.floor(overall * 100) } }));
      await openPack(p);
    } catch (err) {
      set({ pack: { status: 'error', error: err instanceof Error ? err.message : String(err) } });
    }
  }, [set]);

  const onLongPress = useCallback(
    (p: [number, number]) => chooseDestination({ name: t('route.to'), subtitle: `${p[1].toFixed(5)}, ${p[0].toFixed(5)}`, point: p }),
    [t],
  );

  if (pack.status !== 'ready') {
    return pack.status === 'checking' ? <div className="h-full bg-bg" /> : <InstallScreen onInstall={() => void install()} />;
  }

  const split = layout !== 'phone';
  const panel = split ? (layout === 'tablet' ? panelWidth() : Math.min(360, Math.round(window.innerWidth * 0.45))) : 0;
  const mapLeft = split ? panel + (layout === 'tablet' ? RAIL : 0) : 0;

  return (
    <div className="fixed inset-0 overflow-hidden bg-bg" data-layout={layout}>
      {/* Map: same tree position in every layout so it is never re-created. */}
      <div className="absolute inset-y-0 right-0" style={{ left: mapLeft }}>
        <MapView tilesUrl={pack.tilesKey} bbox={pack.manifest.bbox} onBearing={setBearing} onLongPress={onLongPress} />
        {!(navigating && !split) && (
          <div className={`absolute right-4 flex flex-col items-end gap-3 ${split ? 'safe-top top-0' : 'top-[132px]'}`}>
            {split && <StatusPill />}
            <MapButtons bearing={bearing} />
          </div>
        )}
      </div>

      {split ? (
        <aside
          className="safe-left absolute inset-y-0 left-0 flex border-r border-border bg-bg"
          style={{ width: mapLeft }}
          aria-label="Panel"
        >
          {layout === 'tablet' && (
            <div className="safe-top safe-bottom border-r border-border">
              <NavBar variant="rail" />
            </div>
          )}
          <div className="safe-top flex min-w-0 flex-1 flex-col">
            <div className="px-4 pb-3">{navigating ? <NavCard /> : <SearchBar />}</div>
            <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-4"><PanelContent /></div>
            {layout === 'landscape' && <div className="safe-bottom border-t border-border"><NavBar variant="inline" /></div>}
          </div>
        </aside>
      ) : (
        <>
          <header className="safe-top pointer-events-none absolute inset-x-0 top-0 flex flex-col gap-3 px-4">
            {navigating ? (
              <div className="pointer-events-auto"><NavCard /></div>
            ) : (
              <>
                <div className="pointer-events-auto"><SearchBar /></div>
                <div className="pointer-events-auto self-end"><StatusPill /></div>
              </>
            )}
          </header>
          <div className="absolute inset-x-0 bottom-0 flex flex-col">
            <section aria-label="Sheet" className="rounded-t-sheet border-t border-border bg-bg px-4 pb-3 pt-2 shadow-[0_-8px_24px_rgba(0,0,0,0.35)]">
              <div aria-hidden className="mx-auto mb-3 h-1.5 w-10 rounded-chip bg-border" />
              <div className="max-h-[42vh] overflow-y-auto"><PanelContent /></div>
            </section>
            {!navigating && <NavBar variant="bottom" />}
          </div>
        </>
      )}
    </div>
  );
}
