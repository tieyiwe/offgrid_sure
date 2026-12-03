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
import { BlockedScreen } from './components/BlockedScreen';
import { BottomSheet } from './components/BottomSheet';
import { Toast } from './components/Toast';
import { SosScreen } from './components/SosScreen';
import { useCompass } from './hooks/useCompass';
import { useUpdates } from './hooks/useUpdates';
import { useOnline } from './hooks/useOnline';
import { useVisualViewport } from './hooks/useVisualViewport';
import { SearchScreen } from './components/SearchScreen';
import { installBackHandler } from './lib/backNav';
import { setKeepAwake } from './lib/keepAwake';
import { PrepScreen } from './components/PrepScreen';
import { PlansScreen } from './components/PlansScreen';
import { SupportScreen } from './components/SupportScreen';
import { offerQuickStart, QuickStartScreen } from './components/QuickStartScreen';
import { canDownload, claimFromReturn, initBilling, PAYMENTS_ON } from './lib/billing';
import { showToast } from './lib/backNav';
import { useGeolocation } from './hooks/useGeolocation';
import { panelWidth, useLayout } from './hooks/useLayout';
import { chooseDestination } from './lib/actions';
import { MapView } from './map/MapView';
import { packStore } from './pack/packStore';
import { fetchLatestManifest, installErrorText, installPack, openPack } from './lib/packActions';
import { confirmDownload } from './lib/dataPrompt';
import { downloadSize } from './pack/manifest';
import { DataPrompt } from './components/DataPrompt';
import { CATALOG, type CatalogEntry } from './pack/config';
import { useApp } from './store/appStore';

const RAIL = 76;

/** Boot once per page, even if React runs the effect twice (StrictMode) or remounts. */
let boot: Promise<void> | null = null;

/** Opens every installed state (all show on one map, in one search), or reports that none is installed. */
async function openInstalled(): Promise<void> {
  await packStore.cleanup().catch(() => undefined); // can't read the list: delete nothing
  let lastError: unknown = null;
  let ids: string[];
  try {
    ids = await packStore.installedIds();
  } catch (err) {
    // Storage answered with an error (not "empty"): say so; never offer to download over the maps.
    useApp.getState().set({ pack: { status: 'openError', error: err instanceof Error ? err.message : String(err) } });
    return;
  }
  for (const id of ids) {
    try {
      const p = await packStore.load(id);
      // Recorded but files gone (interrupted install, or storage cleared): forget it, so it
      // can be downloaded again instead of being a dead end.
      if (!p) await packStore.forget(id);
      else await openPack(p);
    } catch (err) {
      lastError = err;
    }
  }
  if (useApp.getState().pack.status === 'ready') return;
  useApp.getState().set({ pack: lastError
    ? { status: 'openError', error: lastError instanceof Error ? lastError.message : String(lastError) }
    : { status: 'missing' } });
}

/**
 * On-device SQLite storage can only be open in one window at a time, and an installed app
 * shares storage with its browser tab. Hold a lock for this window's lifetime; a second window
 * waits (showing why) and opens by itself once the first one closes.
 */
function bootOnce(): Promise<void> {
  boot ??= new Promise<void>((resolve) => {
    if (!navigator.locks) return void openInstalled().then(resolve);
    const hold = () => new Promise<void>(() => undefined); // never resolves: lock released when the page closes
    void navigator.locks.request('offgridsure-instance', { ifAvailable: true }, async (lock) => {
      if (lock) {
        await openInstalled();
        resolve();
        return hold();
      }
      useApp.getState().set({ pack: { status: 'elsewhere' } });
      void navigator.locks.request('offgridsure-instance', async () => {
        await openInstalled();
        resolve();
        return hold();
      });
    });
  });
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
  useCompass();
  useUpdates();
  useOnline();
  useEffect(installBackHandler, []);
  // Paid maps: set the download license; after Stripe checkout, fetch the license and show the restore code.
  useEffect(() => {
    initBilling();
    // From the website's plan buttons (/app/#plan=2): open the plans with that one highlighted.
    const openPicked = () => {
      const pick = /[#&]plan=([123])\b/.exec(location.hash);
      if (!pick || !PAYMENTS_ON) return;
      history.replaceState(null, '', location.pathname);
      set({ plansOpen: true, plansTier: Number(pick[1]) as 1 | 2 | 3 });
    };
    openPicked();
    window.addEventListener('hashchange', openPicked);
    void claimFromReturn().then((r) => {
      if (r === 'cancelled') showToast(t('plans.cancelled'));
      else if (r) set({ license: r, plansOpen: true, plansThanks: true });
    }).catch(() => set({ plansOpen: true, toast: t('plans.err.claim') }));
    return () => window.removeEventListener('hashchange', openPicked);
  }, [set, t]);
  // Screen stays on like a GPS app: always while open, or only while navigating (setting).
  // Emergency Prep battery saver lets the screen sleep except while navigating.
  const keepOn = useApp((s) => (s.profile.keepScreenOn === 'always' && !(s.prep.active && s.prep.batterySaver)) || s.nav !== null);
  useEffect(() => setKeepAwake(keepOn), [keepOn]);
  // Private info relocks when the app has been in the background for 2 minutes.
  useEffect(() => {
    let hiddenAt = 0;
    const onVis = () => {
      if (document.hidden) hiddenAt = Date.now();
      else if (hiddenAt && Date.now() - hiddenAt > 120_000) useApp.getState().set({ unlocked: false });
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);
  const tab = useApp((s) => s.tab);
  const sosOpen = useApp((s) => s.sosOpen);
  const prepOpen = useApp((s) => s.prepOpen);
  const plansOpen = useApp((s) => s.plansOpen);
  const supportOpen = useApp((s) => s.supportOpen);
  const quickStartOpen = useApp((s) => s.quickStartOpen);
  const searchOpen = useApp((s) => s.searchOpen);
  useVisualViewport();

  useEffect(() => {
    bootOnce().catch((err: unknown) => set({ pack: { status: 'error', error: String(err) } }));
  }, [set]);

  const install = useCallback(async (entry: CatalogEntry) => {
    // Mobile data: a nudge toward Wi-Fi, never a wall ("Download now" is one tap).
    // (Not yet when a plan is needed first: the plans screen comes first, the question after paying.)
    if (canDownload(entry.id) === 'ok' && !(await confirmDownload(() => fetchLatestManifest(entry).then((m) => (m ? downloadSize(m) : null))))) return;
    set({ pack: { status: 'installing', file: '', percent: 0 } });
    try {
      await installPack(entry, (file, percent) => set({ pack: { status: 'installing', file, percent } }));
      offerQuickStart(); // first map on this phone: invite them to test it in Airplane mode
    } catch (err) {
      set({ pack: { status: 'error', error: installErrorText(err) } });
    }
  }, [set]);

  // A state picked before checkout: on the first-run screen, download it here; otherwise the
  // maps tab picks it up (PacksPanel) so its progress shows where people expect it.
  const autoInstall = useApp((s) => s.autoInstall);
  // Only once boot has finished and found no map: during boot, cleanup could delete the new
  // download's folder, and in another tab the search storage is locked.
  const canAutoInstall = pack.status === 'missing' || pack.status === 'error';
  useEffect(() => {
    if (!autoInstall || !canAutoInstall) return;
    const entry = CATALOG.find((c) => c.id === autoInstall);
    set({ autoInstall: null });
    if (entry) void install(entry);
  }, [autoInstall, canAutoInstall, install, set]);

  const onLongPress = useCallback(
    (p: [number, number]) => chooseDestination({ name: t('route.to'), subtitle: `${p[1].toFixed(5)}, ${p[0].toFixed(5)}`, point: p }),
    [t],
  );

  if (pack.status !== 'ready') {
    if (pack.status === 'checking') return <div className="h-full bg-bg" />;
    if (pack.status === 'elsewhere' || pack.status === 'openError') {
      return (
        <>
          <BlockedScreen />
          {prepOpen && <PrepScreen />}
          {plansOpen && <PlansScreen />}
          {supportOpen && <SupportScreen />}
          {sosOpen && <SosScreen />}
          <DataPrompt />
          <Toast />
        </>
      );
    }
    return (
      <>
        <InstallScreen onInstall={(entry) => void install(entry)} />
        {prepOpen && <PrepScreen />}
          {plansOpen && <PlansScreen />}
          {supportOpen && <SupportScreen />}
          {sosOpen && <SosScreen />}
        <DataPrompt />
          <Toast />
      </>
    );
  }

  const split = layout !== 'phone';
  const panel = split ? (layout === 'tablet' ? panelWidth() : Math.min(360, Math.round(window.innerWidth * 0.45))) : 0;
  const mapLeft = split ? panel + (layout === 'tablet' ? RAIL : 0) : 0;

  return (
    <div className="fixed inset-0 overflow-hidden bg-bg" data-layout={layout}>
      {/* Map: same tree position in every layout so it is never re-created. */}
      <div className="absolute inset-y-0 right-0" style={{ left: mapLeft }}>
        <MapView regions={pack.regions} onBearing={setBearing} onLongPress={onLongPress} />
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
          aria-label={t('a11y.panel')}
        >
          {layout === 'tablet' && (
            <div className="safe-top safe-bottom border-r border-border">
              <NavBar variant="rail" />
            </div>
          )}
          <div className="safe-top flex min-w-0 flex-1 flex-col">
            {tab === 'map' && <div className="px-4 pb-3">{navigating ? <NavCard /> : <SearchBar />}</div>}
            <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-4"><PanelContent /></div>
            {layout === 'landscape' && <div className="safe-bottom border-t border-border"><NavBar variant="inline" /></div>}
          </div>
        </aside>
      ) : (
        <>
          {searchOpen && tab === 'map' && <SearchScreen />}
          {tab === 'map' && (
          <header className="safe-top pointer-events-none absolute inset-x-0 top-0 z-40 flex flex-col gap-3 px-4">
            {navigating ? (
              <div className="pointer-events-auto"><NavCard /></div>
            ) : (
              <>
                <div className="pointer-events-auto"><SearchBar fullScreenOnFocus /></div>
                {!searchOpen && <div className="pointer-events-auto self-end"><StatusPill /></div>}
              </>
            )}
          </header>
          )}
          {tab !== 'map' && (
            <section key={tab} aria-label={t('a11y.panel')} className="anim-slide safe-top absolute inset-x-0 top-0 bottom-[72px] z-10 overflow-y-auto overscroll-contain bg-bg px-4 pb-6">
              <PanelContent />
            </section>
          )}
          <div className="absolute inset-x-0 bottom-0 flex flex-col">
            {tab === 'map' && <BottomSheet><PanelContent /></BottomSheet>}
            {!navigating && <NavBar variant="bottom" />}
          </div>
        </>
      )}
      {prepOpen && <PrepScreen />}
          {plansOpen && <PlansScreen />}
          {supportOpen && <SupportScreen />}
          {quickStartOpen && <QuickStartScreen />}
          {sosOpen && <SosScreen />}
      <DataPrompt />
          <Toast />
    </div>
  );
}
