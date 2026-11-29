/** "New version" and "Map update" bars: one tap each, nothing to delete by hand. */
import { RefreshCw } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { applyAppUpdate } from '../hooks/useUpdates';
import { formatBytes } from '../lib/format';
import { runPackUpdate } from '../lib/updates';
import { downloadSize } from '../pack/manifest';
import { useApp } from '../store/appStore';

const bar = 'flex items-center gap-3 rounded-card border border-info-soft-border bg-info-soft p-3 text-[13px] text-info-soft-text';
const btn = 'h-11 shrink-0 rounded-[10px] bg-info px-4 text-[13px] font-bold text-bg';

export function UpdateBars() {
  const { t } = useTranslation();
  const appReady = useApp((s) => s.appUpdateReady);
  const upd = useApp((s) => s.packUpdate);
  const region = useApp((s) => (s.pack.status === 'ready' ? s.pack.manifest.name : ''));
  return (
    <>
      {appReady && (
        <div className={bar} role="status" data-testid="app-update">
          <RefreshCw size={18} aria-hidden className="shrink-0" />
          <p className="flex-1">{t('updates.app')}</p>
          <button type="button" className={btn} onClick={applyAppUpdate}>{t('updates.button')}</button>
        </div>
      )}
      {upd?.status === 'available' && (
        <div className={bar} role="status" data-testid="pack-update">
          <RefreshCw size={18} aria-hidden className="shrink-0" />
          <p className="flex-1">{t('updates.pack', { region, date: upd.manifest.version.slice(0, 10), size: formatBytes(downloadSize(upd.manifest)) })}</p>
          <button type="button" className={btn} onClick={() => void runPackUpdate()}>{t('updates.button')}</button>
        </div>
      )}
      {upd?.status === 'updating' && (
        <div className={bar} role="status">
          <div className="flex-1">
            <p>{t('updates.packUpdating', { region, percent: upd.percent })}</p>
            <div className="mt-2 h-1.5 overflow-hidden rounded-chip bg-surface-2"><div className="h-full bg-info" style={{ width: `${upd.percent}%` }} /></div>
          </div>
        </div>
      )}
      {upd?.status === 'done' && <p role="status" className="text-[13px] text-success-soft-text">{t('updates.packDone', { region })}</p>}
      {upd?.status === 'wifi' && <p role="alert" className="text-[13px] text-info-soft-text">{t('install.wifiOnlyBlocked')}</p>}
      {upd?.status === 'error' && <p role="alert" className="text-[13px] text-danger-soft-text">{t('updates.packFailed', { error: upd.error })}</p>}
    </>
  );
}
