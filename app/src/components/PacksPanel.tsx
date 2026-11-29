/**
 * Offline map packs: the installed region, storage meter, updates (verified, atomic),
 * delete, Wi-Fi-only downloads, language, and the app-install shortcut.
 */
import { RefreshCw, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { setLanguage } from '../i18n';
import { formatBytes } from '../lib/format';
import { deletePack } from '../lib/packActions';
import { checkPackUpdate } from '../lib/updates';
import { saveProfile } from '../lib/profile';
import { COMING_SOON } from '../pack/config';
import { packSize } from '../pack/manifest';
import { useApp } from '../store/appStore';
import { PanelHeader } from './PanelHeader';
import { InstallAppCard } from './InstallAppCard';
import { UpdateBars } from './UpdateBars';

export function PacksPanel() {
  const { t, i18n } = useTranslation();
  const pack = useApp((s) => s.pack);
  const profile = useApp((s) => s.profile);
  const [storage, setStorage] = useState<{ usage: number; quota: number } | null>(null);
  const [check, setCheck] = useState<'idle' | 'checking' | 'current' | 'offline'>('idle');
  const updateStatus = useApp((s) => s.packUpdate?.status);

  useEffect(() => {
    void navigator.storage?.estimate?.().then((e) => setStorage({ usage: e.usage ?? 0, quota: e.quota ?? 0 }));
  }, [updateStatus]);

  if (pack.status !== 'ready') return null;
  const m = pack.manifest;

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

      <h3 className="label-caps mt-1">{t('packs.installed')}</h3>
      <div className="flex items-center gap-3 rounded-card border border-border bg-surface p-[14px]">
        <span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-full bg-success" />
        <div className="min-w-0 flex-1">
          <p className="text-[15px] font-semibold text-text">{m.name}</p>
          <p className="text-[13px] text-text-2">{t('packs.version', { date: m.version.slice(0, 10) })}</p>
        </div>
        <span className="text-[13px] font-semibold text-text-2">{formatBytes(packSize(m))}</span>
      </div>

      <UpdateBars />
      {check === 'current' && <p role="status" className="text-[13px] text-success-soft-text">{t('packs.upToDate')}</p>}
      {check === 'offline' && <p role="status" className="text-[13px] text-text-muted">{t('packs.checkOffline')}</p>}

      <div className="grid grid-cols-2 gap-2">
        <button type="button" onClick={() => void runCheck()} disabled={check === 'checking' || updateStatus === 'updating'}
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
