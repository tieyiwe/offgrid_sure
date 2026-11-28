/**
 * Offline map packs: the installed region, storage meter, updates (verified, atomic),
 * delete, Wi-Fi-only downloads, language, and the app-install shortcut.
 */
import { RefreshCw, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { setLanguage } from '../i18n';
import { formatBytes } from '../lib/format';
import { blockedByWifiOnly, catalogEntry, deletePack, fetchLatestManifest, installPack } from '../lib/packActions';
import { saveProfile } from '../lib/profile';
import { COMING_SOON } from '../pack/config';
import { type PackManifest, packSize } from '../pack/manifest';
import { useApp } from '../store/appStore';
import { InstallAppCard } from './InstallAppCard';

type Update = { status: 'idle' } | { status: 'checking' } | { status: 'current' } | { status: 'offline' }
  | { status: 'available'; manifest: PackManifest } | { status: 'updating'; percent: number } | { status: 'error'; error: string };

export function PacksPanel() {
  const { t, i18n } = useTranslation();
  const pack = useApp((s) => s.pack);
  const profile = useApp((s) => s.profile);
  const [storage, setStorage] = useState<{ usage: number; quota: number } | null>(null);
  const [update, setUpdate] = useState<Update>({ status: 'idle' });

  useEffect(() => {
    void navigator.storage?.estimate?.().then((e) => setStorage({ usage: e.usage ?? 0, quota: e.quota ?? 0 }));
  }, [update.status]);

  if (pack.status !== 'ready') return null;
  const m = pack.manifest;
  const entry = catalogEntry(m.id);

  const check = async () => {
    if (!entry) return;
    setUpdate({ status: 'checking' });
    const latest = await fetchLatestManifest(entry);
    if (!latest) return setUpdate({ status: 'offline' });
    setUpdate(latest.version > m.version ? { status: 'available', manifest: latest } : { status: 'current' });
  };
  const runUpdate = async () => {
    if (!entry) return;
    if (blockedByWifiOnly()) return setUpdate({ status: 'error', error: t('install.wifiOnlyBlocked') });
    try {
      await installPack(entry, (_f, percent) => setUpdate({ status: 'updating', percent }));
      setUpdate({ status: 'current' });
    } catch (err) {
      setUpdate({ status: 'error', error: err instanceof Error ? err.message : String(err) });
    }
  };
  const setWifiOnly = (wifiOnly: boolean) => {
    const next = { ...profile, wifiOnly };
    saveProfile(next);
    useApp.getState().set({ profile: next });
  };

  return (
    <section className="flex flex-col gap-3" aria-label={t('nav.packs')} data-testid="packs-panel">
      <h2 className="font-display text-[22px] font-bold text-text">{t('packs.title')}</h2>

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

      <h3 className="label-caps mt-1">{t('packs.installed')}</h3>
      <div className="flex items-center gap-3 rounded-card border border-border bg-surface p-[14px]">
        <span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-full bg-success" />
        <div className="min-w-0 flex-1">
          <p className="text-[15px] font-semibold text-text">{m.name}</p>
          <p className="text-[13px] text-text-2">{t('packs.version', { date: m.version })}</p>
        </div>
        <span className="text-[13px] font-semibold text-text-2">{formatBytes(packSize(m))}</span>
      </div>

      {update.status === 'available' && (
        <div className="flex items-center gap-3 rounded-card border border-info-soft-border bg-info-soft p-[14px] text-info-soft-text">
          <p className="flex-1 text-[13px]">{t('packs.updateAvailable', { date: update.manifest.version, size: formatBytes(packSize(update.manifest)) })}</p>
          <button type="button" onClick={() => void runUpdate()} className="h-11 rounded-[10px] bg-info px-4 text-[13px] font-bold text-bg">{t('packs.update')}</button>
        </div>
      )}
      {update.status === 'updating' && <p role="status" className="text-[13px] text-info-soft-text">{t('packs.updating', { percent: update.percent })}</p>}
      {update.status === 'current' && <p role="status" className="text-[13px] text-success-soft-text">{t('packs.upToDate')}</p>}
      {update.status === 'offline' && <p role="status" className="text-[13px] text-text-muted">{t('packs.checkOffline')}</p>}
      {update.status === 'error' && <p role="alert" className="text-[13px] text-danger-soft-text">{update.error}</p>}

      <div className="grid grid-cols-2 gap-2">
        <button type="button" onClick={() => void check()} disabled={update.status === 'checking' || update.status === 'updating'}
          className="flex h-12 items-center justify-center gap-2 rounded-[12px] border border-border bg-surface text-[13px] font-semibold text-text-2">
          <RefreshCw size={18} strokeWidth={2.2} aria-hidden /> {t('packs.checkUpdates')}
        </button>
        <button type="button" onClick={() => window.confirm(t('packs.deleteConfirm', { region: m.name })) && void deletePack(m.id)}
          className="flex h-12 items-center justify-center gap-2 rounded-[12px] border border-danger-soft-border bg-danger-soft text-[13px] font-semibold text-danger-soft-text">
          <Trash2 size={18} strokeWidth={2.2} aria-hidden /> {t('packs.delete')}
        </button>
      </div>

      <details className="rounded-card border border-border bg-surface p-[14px]">
        <summary className="cursor-pointer text-[13px] font-semibold text-text-2">{t('packs.addRegion')}</summary>
        <p className="mt-2 text-[13px] text-text-muted">{t('packs.addRegionSoon')}</p>
        <p className="mt-2 text-[12px] leading-relaxed text-text-muted">{COMING_SOON.join(' · ')}</p>
      </details>

      <h3 className="label-caps mt-1">{t('packs.settings')}</h3>
      <label className="flex min-h-[52px] items-center justify-between gap-3 rounded-card border border-border bg-surface px-[14px]">
        <span className="text-[15px] text-text">{t('packs.wifiOnly')}</span>
        <input type="checkbox" checked={profile.wifiOnly} onChange={(e) => setWifiOnly(e.target.checked)} className="h-6 w-6 accent-[#FF7A1A]" />
      </label>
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
      <p className="text-[12px] text-text-muted">{t('map.attribution')}</p>
    </section>
  );
}
