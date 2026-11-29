/**
 * Shown instead of the map when it can't be opened right now: the app is open in another
 * window, or the installed map failed to open. Never asks to download again; SOS stays reachable.
 */
import { AppWindow, TriangleAlert } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useApp } from '../store/appStore';

export function BlockedScreen() {
  const { t } = useTranslation();
  const pack = useApp((s) => s.pack);
  const elsewhere = pack.status === 'elsewhere';
  const Icon = elsewhere ? AppWindow : TriangleAlert;
  return (
    <main className="safe-top safe-bottom flex min-h-full items-center justify-center bg-bg px-4" data-testid="blocked-screen">
      <div className="flex w-full max-w-[420px] flex-col gap-4">
        <span className="grid h-14 w-14 place-items-center rounded-card bg-info-soft text-info" aria-hidden><Icon size={28} strokeWidth={2.2} /></span>
        <h1 className="font-display text-[24px] font-bold text-text">{elsewhere ? t('blocked.elsewhereTitle') : t('blocked.errorTitle')}</h1>
        <p className="text-[15px] text-text-2">{elsewhere ? t('blocked.elsewhereBody') : t('blocked.errorBody')}</p>
        {pack.status === 'openError' && <p className="rounded-[12px] border border-border bg-surface p-3 text-[12px] text-text-muted">{pack.error}</p>}
        {elsewhere ? (
          <p role="status" className="text-[13px] text-text-muted">{t('blocked.waiting')}</p>
        ) : (
          <button type="button" onClick={() => location.reload()} className="h-14 rounded-[14px] bg-accent text-[16px] font-bold text-on-accent">{t('blocked.retry')}</button>
        )}
        <button type="button" onClick={() => useApp.getState().set({ sosOpen: true })}
          className="h-12 rounded-[12px] border border-danger-soft-border bg-danger-soft text-[15px] font-semibold text-danger-soft-text">
          {t('install.openSos')}
        </button>
      </div>
    </main>
  );
}
