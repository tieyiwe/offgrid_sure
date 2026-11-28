/** Puts OffgridSure on the home screen so it opens full-screen like a native app. */
import { Check, Download, Share } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { promptInstall, useInstallState } from '../lib/pwaInstall';

export function InstallAppCard({ compact = false }: { compact?: boolean }) {
  const { t } = useTranslation();
  const state = useInstallState();
  if (state === 'installed') {
    return compact ? null : (
      <p className="inline-flex items-center gap-2 text-[13px] text-success-soft-text"><Check size={16} aria-hidden /> {t('installApp.installed')}</p>
    );
  }
  if (compact && state !== 'available') return null;
  return (
    <div className="flex flex-col gap-2 rounded-card border border-info-soft-border bg-info-soft p-[14px] text-info-soft-text" data-testid="install-app">
      <p className="text-[15px] font-semibold text-text">{t('installApp.title')}</p>
      {state === 'available' && (
        <button type="button" onClick={() => void promptInstall()}
          className="flex h-12 items-center justify-center gap-2 rounded-[12px] bg-info text-[15px] font-bold text-bg">
          <Download size={20} strokeWidth={2.4} aria-hidden /> {t('installApp.button')}
        </button>
      )}
      {state === 'ios' && (
        <p className="inline-flex flex-wrap items-center gap-1 text-[13px]">
          {t('installApp.iosStep1')} <Share size={16} aria-label="Share" /> {t('installApp.iosStep2')}
        </p>
      )}
      {state === 'manual' && <p className="text-[13px]">{t('installApp.manual')}</p>}
    </div>
  );
}
