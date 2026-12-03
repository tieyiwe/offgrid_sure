/**
 * Offline map packs: installed states (update / delete each), add more states, storage meter,
 * Wi-Fi-only downloads, language, and the app-install shortcut.
 */
import { Download, RefreshCw, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { setLanguage } from '../i18n';
import { formatBytes } from '../lib/format';
import { deletePack, fetchLatestManifest, installErrorText, installPack } from '../lib/packActions';
import { checkPackUpdate } from '../lib/updates';
import { saveProfile } from '../lib/profile';
import { CATALOG, type CatalogEntry, COMING_SOON, matchesState, visibleEntries } from '../pack/config';
import { downloadSize, packSize } from '../pack/manifest';
import { useApp } from '../store/appStore';
import { confirmDownload } from '../lib/dataPrompt';
import { canDownload, PAYMENTS_ON } from '../lib/billing';
import { PlanSummary } from './PlansScreen';
import { PanelHeader } from './PanelHeader';
import { InstallAppCard } from './InstallAppCard';
import { UpdateBars } from './UpdateBars';
import { SupportEntry, SupportLink } from './SupportScreen';

/** Available states not installed yet: size shown before downloading, one download at a time. */
function AddStates() {
  const { t } = useTranslation();
  const pack = useApp((s) => s.pack); // select stable state, derive below (no new arrays in selectors)
  const installed = pack.status === 'ready' ? pack.regions.map((r) => r.manifest.id) : [];
  const [sizes, setSizes] = useState<Record<string, number | null>>({});
  const [busy, setBusy] = useState<{ id: string; percent: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Arriving from "Get the Texas map": the list opens filtered to that state, in view.
  const [query, setQuery] = useState(() => useApp.getState().packsQuery);
  const sectionRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!useApp.getState().packsQuery) return;
    useApp.getState().set({ packsQuery: '' });
    sectionRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }, []);
  const available = CATALOG.filter((c) => !installed.includes(c.id));
  const shown = visibleEntries(available, sizes).filter((c) => matchesState(c.name, query));
  const requested = useRef(new Set<string>());
  const availableIds = available.map((c) => c.id).join(',');

  // Download sizes, fetched once per state.
  useEffect(() => {
    for (const c of CATALOG) {
      if (!availableIds.split(',').includes(c.id) || requested.current.has(c.id)) continue;
      requested.current.add(c.id);
      void fetchLatestManifest(c).then((m) => setSizes((s) => ({ ...s, [c.id]: m ? downloadSize(m) : null })));
    }
  }, [availableIds]);

  const add = async (entry: CatalogEntry) => {
    setError(null);
    if (canDownload(entry.id) === 'ok' && !(await confirmDownload(sizes[entry.id]))) return; // plan first, then this question
    setBusy({ id: entry.id, percent: 0 });
    try {
      await installPack(entry, (_f, percent) => setBusy({ id: entry.id, percent }));
    } catch (err) {
      setError(installErrorText(err));
    } finally {
      setBusy(null);
    }
  };

  // A state picked before checkout: start its download as soon as the plan is active.
  const autoInstall = useApp((s) => s.autoInstall);
  useEffect(() => {
    if (!autoInstall || busy) return;
    const entry = CATALOG.find((c) => c.id === autoInstall);
    useApp.getState().set({ autoInstall: null });
    if (entry && !installed.includes(entry.id)) void add(entry);
  }, [autoInstall]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <section ref={sectionRef} className="flex flex-col gap-2 scroll-mt-4" aria-label={t('packs.addRegion')} data-testid="add-states">
      <h3 className="label-caps mt-1">{t('packs.addRegion')}</h3>
      {available.length > 0 && (
        <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('install.searchStates')}
          aria-label={t('install.searchStates')} autoComplete="off" enterKeyHint="search"
          className="h-12 rounded-card border border-border bg-surface px-[14px] text-[16px] text-text placeholder:text-text-muted" />
      )}
      {available.length > 0 && shown.length === 0 && <p className="text-[13px] text-text-muted">{t('install.noStateMatch', { query })}</p>}
      {shown.map((c) => (
        <div key={c.id} className="flex items-center gap-3 rounded-card border border-border bg-surface p-[14px]">
          <div className="min-w-0 flex-1">
            <p className="text-[15px] font-semibold text-text">{c.name}</p>
            <p className="text-[13px] text-text-2">
              {busy?.id === c.id ? t('install.progress', { file: '', percent: busy.percent })
                : sizes[c.id] === undefined ? '…' : sizes[c.id] === null ? t('packs.offlineSize') : formatBytes(sizes[c.id]!)}
            </p>
            {busy?.id === c.id && (
              <div className="mt-2 h-1.5 overflow-hidden rounded-chip bg-surface-2"><div className="h-full bg-accent" style={{ width: `${busy.percent}%` }} /></div>
            )}
          </div>
          <button type="button" disabled={busy !== null || sizes[c.id] === null} onClick={() => void add(c)}
            aria-label={t('packs.downloadState', { region: c.name })}
            className="grid h-11 w-11 place-items-center rounded-[12px] bg-accent text-on-accent disabled:opacity-40">
            <Download size={20} strokeWidth={2.4} />
          </button>
        </div>
      ))}
      {available.length === 0 && <p className="text-[13px] text-text-muted">{t('packs.allInstalled')}</p>}
      {error && <p role="alert" className="text-[13px] text-danger-soft-text">{error}</p>}
      {error && <SupportLink issue="download" />}
      {COMING_SOON.length > 0 && (
        <details className="rounded-card border border-border bg-surface p-[14px]">
          <summary className="cursor-pointer text-[13px] font-semibold text-text-2">{t('install.comingSoon', { count: COMING_SOON.length })}</summary>
          <p className="mt-2 text-[12px] leading-relaxed text-text-muted">{COMING_SOON.join(' · ')}</p>
        </details>
      )}
    </section>
  );
}

export function PacksPanel() {
  const { t, i18n } = useTranslation();
  const pack = useApp((s) => s.pack);
  const profile = useApp((s) => s.profile);
  const [storage, setStorage] = useState<{ usage: number; quota: number } | null>(null);
  const [check, setCheck] = useState<'idle' | 'checking' | 'current' | 'offline'>('idle');
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const regionCount = pack.status === 'ready' ? pack.regions.length : 0;

  useEffect(() => {
    void navigator.storage?.estimate?.().then((e) => setStorage({ usage: e.usage ?? 0, quota: e.quota ?? 0 }));
  }, [regionCount]);

  if (pack.status !== 'ready') return null;

  const runCheck = async () => {
    setCheck('checking');
    const r = await checkPackUpdate();
    setCheck(r === 'available' ? 'idle' : r);
  };
  const setWifiOnly = (wifiOnly: boolean) => {
    const next = { ...profile, wifiOnly };
    saveProfile(next);
    useApp.getState().set({ profile: next });
  };

  return (
    <section className="flex flex-col gap-3" aria-label={t('nav.packs')} data-testid="packs-panel">
      <PanelHeader title={t('packs.title')} />

      {storage && storage.quota > 0 && (
        <div className="rounded-card border border-border bg-surface p-[14px]">
          <div className="flex justify-between text-[13px]">
            <span className="label-caps">{t('packs.storage')}</span>
            <span className="text-text-2">{t('packs.used', { used: formatBytes(storage.usage), free: formatBytes(storage.quota - storage.usage) })}</span>
          </div>
          <div className="mt-2 h-2 overflow-hidden rounded-chip bg-surface-2">
            <div className="h-full bg-info" style={{ width: `${Math.min(100, (storage.usage / storage.quota) * 100)}%` }} />
          </div>
        </div>
      )}

      {PAYMENTS_ON && <PlanSummary />}

      <h3 className="label-caps mt-1">{t('packs.installed')}</h3>
      {pack.regions.map(({ manifest: m }) => (
        <div key={m.id} className="flex items-center gap-3 rounded-card border border-border bg-surface p-[14px]" data-testid={`installed-${m.id}`}>
          <span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-full bg-success" />
          <div className="min-w-0 flex-1">
            <p className="text-[15px] font-semibold text-text">{m.name}</p>
            <p className="text-[13px] text-text-2">{t('packs.version', { date: m.version.slice(0, 10) })} · {formatBytes(packSize(m))}</p>
          </div>
          <button type="button" aria-label={t('packs.deleteState', { region: m.name })}
            onClick={() => {
              if (!window.confirm(t('packs.deleteConfirm', { region: m.name }))) return;
              setDeleteError(null);
              deletePack(m.id).catch(() => setDeleteError(t('packs.deleteFailed', { region: m.name })));
            }}
            className="grid h-11 w-11 place-items-center rounded-[12px] border border-danger-soft-border bg-danger-soft text-danger-soft-text">
            <Trash2 size={18} strokeWidth={2.2} />
          </button>
        </div>
      ))}
      {deleteError && <p role="alert" className="text-[13px] text-danger-soft-text">{deleteError}</p>}

      <UpdateBars />
      {check === 'current' && <p role="status" className="text-[13px] text-success-soft-text">{t('packs.upToDate')}</p>}
      {check === 'offline' && <p role="status" className="text-[13px] text-text-muted">{t('packs.checkOffline')}</p>}
      <button type="button" onClick={() => void runCheck()} disabled={check === 'checking'}
        className="flex h-12 items-center justify-center gap-2 rounded-[12px] border border-border bg-surface text-[13px] font-semibold text-text-2">
        <RefreshCw size={18} strokeWidth={2.2} aria-hidden /> {t('packs.checkUpdates')}
      </button>

      <AddStates />

      <h3 className="label-caps mt-1">{t('packs.settings')}</h3>
      <label className="flex min-h-[52px] items-center justify-between gap-3 rounded-card border border-border bg-surface px-[14px]">
        <span className="text-[15px] text-text">{t('packs.wifiOnly')}</span>
        <input type="checkbox" checked={profile.wifiOnly} onChange={(e) => setWifiOnly(e.target.checked)} className="h-6 w-6 accent-[#FF7A1A]" />
      </label>
      <div className="flex flex-col gap-2 rounded-card border border-border bg-surface p-[14px]">
        <span className="text-[15px] text-text">{t('packs.keepScreenOn')}</span>
        <div role="radiogroup" className="grid grid-cols-2 gap-1">
          {(['always', 'navigating'] as const).map((v) => (
            <button key={v} type="button" role="radio" aria-checked={profile.keepScreenOn === v}
              onClick={() => { const next = { ...profile, keepScreenOn: v }; saveProfile(next); useApp.getState().set({ profile: next }); }}
              className={`h-11 rounded-[10px] border text-[13px] font-semibold ${
                profile.keepScreenOn === v ? 'border-accent-soft-border bg-accent-soft text-accent-soft-text' : 'border-border bg-bg text-text-muted'}`}>
              {t(`packs.keepScreenOn_${v}`)}
            </button>
          ))}
        </div>
        <p className="text-[12px] text-text-muted">{t('packs.keepScreenOnHint')}</p>
      </div>
      <div className="flex min-h-[52px] items-center justify-between gap-3 rounded-card border border-border bg-surface px-[14px]">
        <span className="text-[15px] text-text">{t('language')}</span>
        <div className="flex gap-1">
          {(['en', 'fr'] as const).map((l) => (
            <button key={l} type="button" onClick={() => setLanguage(l)} aria-pressed={i18n.language === l}
              className={`h-11 min-w-[52px] rounded-[10px] border px-3 text-[13px] font-bold uppercase ${
                i18n.language === l ? 'border-accent-soft-border bg-accent-soft text-accent-soft-text' : 'border-border bg-bg text-text-muted'}`}>
              {l}
            </button>
          ))}
        </div>
      </div>
      <InstallAppCard />
      <SupportEntry />
      <section className="flex flex-col gap-2 rounded-card border border-border bg-surface p-[14px]" aria-label={t('about.title')}>
        <h3 className="label-caps">{t('about.title')}</h3>
        <p className="text-[13px] text-text-2">{t('about.disclaimer')}</p>
        <p className="text-[13px] text-text-2">{t('about.by')}</p>
        <p className="text-[13px]">
          <a className="text-accent-text underline" href="/privacy" target="_blank" rel="noopener">{t('about.privacy')}</a>
          {' · '}
          <a className="text-accent-text underline" href="/terms" target="_blank" rel="noopener">{t('about.terms')}</a>
        </p>
        <p className="text-[12px] text-text-muted">{t('map.attribution')}</p>
      </section>
    </section>
  );
}
