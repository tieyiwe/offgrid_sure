/**
 * First run: choose which state to download before anything is fetched.
 * With location on, the state covering the user is suggested and must be confirmed;
 * otherwise (or if they want another one) they pick from the list. Size is always shown.
 */
import { Check, Download, MapPin, Tag } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { PAYMENTS_ON } from '../lib/billing';
import { fetchLatestManifest } from '../lib/packActions';
import { formatBytes } from '../lib/format';
import { CATALOG, type CatalogEntry, COMING_SOON, matchesState, visibleEntries } from '../pack/config';
import { downloadSize, type PackManifest, rankByPoint } from '../pack/manifest';
import { ensureOutlines } from '../pack/outlines';
import { useApp } from '../store/appStore';

type Detect = 'locating' | 'inside' | 'outside' | 'unknown';

export function InstallScreen({ onInstall }: { onInstall: (entry: CatalogEntry) => void }) {
  const { t } = useTranslation();
  const pack = useApp((s) => s.pack);
  const lic = useApp((s) => s.license);
  const [manifests, setManifests] = useState<Record<string, PackManifest>>({});
  const [selected, setSelected] = useState<string | null>(null);
  const [detect, setDetect] = useState<Detect>('locating');
  const [picking, setPicking] = useState(false);
  const [query, setQuery] = useState('');

  // Sizes and coverage of the available regions.
  useEffect(() => {
    void Promise.all(CATALOG.map(async (c) => [c.id, await fetchLatestManifest(c)] as const)).then((list) =>
      setManifests(Object.fromEntries(list.filter((x): x is [string, PackManifest] => x[1] !== null))));
  }, []);

  // One location fix to suggest the right state (never sent anywhere).
  useEffect(() => {
    if (!('geolocation' in navigator) || !window.isSecureContext) return void setDetect('unknown');
    navigator.geolocation.getCurrentPosition(
      (p) => useApp.getState().set({ position: [p.coords.longitude, p.coords.latitude], positionAt: Date.now() }),
      () => setDetect('unknown'),
      { enableHighAccuracy: false, timeout: 15_000, maximumAge: 600_000 },
    );
    // The geolocation timeout only starts once permission is given: an unanswered prompt, or a
    // fix with no state list to match it against (offline), would leave the picker hidden for
    // good. Fall back to the plain list.
    const fallback = setTimeout(() => setDetect((d) => (d === 'locating' ? 'unknown' : d)), 20_000);
    return () => clearTimeout(fallback);
  }, []);

  const position = useApp((s) => s.position);
  useEffect(() => {
    if (!position || Object.keys(manifests).length === 0) return;
    let live = true;
    // The user's state: exact outlines when they load, else the best box guess (see rankByPoint).
    void ensureOutlines().then(() => {
      if (!live) return;
      const hit = rankByPoint(CATALOG.filter((c) => manifests[c.id]), (c) => manifests[c.id], position[0], position[1])[0];
      setDetect(hit ? 'inside' : 'outside');
      if (hit) setSelected((s) => s ?? hit.id);
    });
    return () => { live = false; };
  }, [position, manifests]);

  const entry = CATALOG.find((c) => c.id === selected) ?? null;
  const shown = visibleEntries(CATALOG, manifests).filter((c) => matchesState(c.name, query));
  const size = entry && manifests[entry.id] ? formatBytes(downloadSize(manifests[entry.id])) : null;
  const busy = pack.status === 'installing';
  const showPicker = picking || detect === 'outside' || detect === 'unknown';

  const start = () => {
    if (!entry) return;
    onInstall(entry);
  };

  return (
    <main className="safe-top safe-bottom flex min-h-full justify-center overflow-y-auto bg-bg px-4 py-8">
      <div className="flex w-full max-w-[460px] flex-col gap-5">
        <div>
          <p className="label-caps">{t('app.name')}</p>
          <h1 className="mt-2 font-display text-[28px] font-bold leading-tight text-text">{t('install.title')}</h1>
          <p className="mt-3 text-[15px] text-text-2">{t('install.intro')}</p>
        </div>

        {!window.isSecureContext && (
          <p role="alert" className="rounded-[12px] border border-info-soft-border bg-info-soft p-3 text-[13px] text-info-soft-text">
            {t('install.insecure')}
          </p>
        )}

        {/* Location-based suggestion, to confirm. */}
        {detect === 'locating' && <p role="status" className="text-[13px] text-text-muted">{t('install.locating')}</p>}
        {detect === 'inside' && entry && !picking && (
          <div className="flex items-start gap-3 rounded-card border border-accent-soft-border bg-accent-soft p-[14px]" data-testid="install-suggestion">
            <MapPin size={22} strokeWidth={2.2} className="mt-0.5 shrink-0 text-accent-text" aria-hidden />
            <div className="min-w-0 flex-1">
              <p className="text-[15px] font-semibold text-text">{t('install.youAreIn', { region: entry.name })}</p>
              <p className="mt-1 text-[13px] text-accent-soft-text">{t('install.confirmRegion', { region: entry.name })}</p>
              <button type="button" onClick={() => setPicking(true)} className="mt-2 h-11 text-[13px] font-semibold text-accent-text underline">
                {t('install.chooseOther')}
              </button>
            </div>
          </div>
        )}
        {detect === 'outside' && <p className="text-[13px] text-text-2">{t('install.outside')}</p>}

        {/* State picker. */}
        {showPicker && (
          <section aria-label={t('install.pickState')} className="flex flex-col gap-2" data-testid="state-picker">
            <h2 className="label-caps">{t('install.pickState')}</h2>
            <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('install.searchStates')}
              aria-label={t('install.searchStates')} autoComplete="off" enterKeyHint="search"
              className="h-12 rounded-card border border-border bg-surface px-[14px] text-[16px] text-text placeholder:text-text-muted" />
            {shown.length === 0 && <p className="text-[13px] text-text-muted">{t('install.noStateMatch', { query })}</p>}
            <div role="radiogroup" className="flex flex-col gap-2">
              {shown.map((c) => (
                <button key={c.id} type="button" role="radio" aria-checked={selected === c.id} onClick={() => setSelected(c.id)}
                  className={`flex min-h-[56px] items-center gap-3 rounded-card border p-[14px] text-left ${
                    selected === c.id ? 'border-accent-soft-border bg-accent-soft' : 'border-border bg-surface'}`}>
                  <span className={`grid h-6 w-6 shrink-0 place-items-center rounded-full border-2 ${selected === c.id ? 'border-accent bg-accent text-on-accent' : 'border-border'}`} aria-hidden>
                    {selected === c.id && <Check size={14} strokeWidth={3} />}
                  </span>
                  <span className="flex-1 text-[15px] font-semibold text-text">{c.name}</span>
                  <span className="text-[13px] text-text-muted">{manifests[c.id] ? formatBytes(downloadSize(manifests[c.id])) : ''}</span>
                </button>
              ))}
            </div>
            {COMING_SOON.length > 0 && (
              <details className="rounded-card border border-border bg-surface p-[14px]">
                <summary className="cursor-pointer text-[13px] font-semibold text-text-2">{t('install.comingSoon', { count: COMING_SOON.length })}</summary>
                <p className="mt-2 text-[13px] leading-relaxed text-text-muted">{COMING_SOON.join(' · ')}</p>
              </details>
            )}
          </section>
        )}

        {entry && <p className="text-[13px] text-text-muted">{size ? t('install.sizeNote', { size }) : t('install.wifiHint')}</p>}

        {pack.status === 'error' && window.isSecureContext && (
          <p role="alert" className="rounded-[12px] border border-danger-soft-border bg-danger-soft p-3 text-[13px] text-danger-soft-text">
            {t('install.failed', { error: pack.error })}
          </p>
        )}

        {busy ? (
          <div role="status" className="flex flex-col gap-2">
            <div className="h-3 overflow-hidden rounded-chip bg-surface-2">
              <div className="h-full bg-accent transition-[width]" style={{ width: `${pack.percent}%` }} />
            </div>
            <p className="text-[13px] text-text-2">
              {pack.percent >= 100 ? t('install.verifying') : t('install.progress', { file: pack.file, percent: pack.percent })}
            </p>
          </div>
        ) : (
          <button type="button" onClick={start} disabled={!entry} data-testid="install-pack"
            className="flex h-14 items-center justify-center gap-2 rounded-[14px] bg-accent text-[16px] font-bold text-on-accent disabled:opacity-40">
            <Download size={22} strokeWidth={2.4} aria-hidden />
            {entry ? t(pack.status === 'error' ? 'install.retryRegion' : 'install.start', { region: entry.name }) : t('install.pickFirst')}
          </button>
        )}
        {/* Paid maps: plans and prices are one tap away from the first screen (also from the website's plan buttons). */}
        {PAYMENTS_ON && !busy && (
          <button type="button" onClick={() => useApp.getState().set({ plansOpen: true })} data-testid="see-plans"
            className="flex h-12 items-center justify-center gap-2 rounded-[12px] border border-accent text-[15px] font-bold text-accent-text">
            <Tag size={18} aria-hidden /> {lic ? t('plans.yourPlanIs', { plan: t(`plans.tier${lic.tier}.name`) }) : t('plans.seePlans')}
          </button>
        )}
        <button type="button" onClick={() => useApp.getState().set({ sosOpen: true })}
          className="h-12 rounded-[12px] border border-danger-soft-border bg-danger-soft text-[15px] font-semibold text-danger-soft-text">
          {t('install.openSos')}
        </button>
        <p className="text-[12px] text-text-muted">{t('map.attribution')}</p>
      </div>
    </main>
  );
}
