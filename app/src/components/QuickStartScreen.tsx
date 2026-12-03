/**
 * Quick start, shown once right after the first map finishes downloading: asks people to put the
 * phone in Airplane mode and try the app with no connection, so they trust it before they need it.
 * A live badge turns green the moment the phone is really offline. Reopen it from the Me tab.
 */
import { CheckCircle2, Plane, Rocket, WifiOff, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useApp } from '../store/appStore';

const SEEN_KEY = 'offgridsure.quickStartSeen';

/** True once the guide has been shown on this phone (kept on the device only). */
export function quickStartSeen(): boolean {
  try { return localStorage.getItem(SEEN_KEY) === '1'; } catch { return false; }
}

/** Opens the guide after the first map download (never again automatically). */
export function offerQuickStart(): void {
  if (quickStartSeen()) return;
  try { localStorage.setItem(SEEN_KEY, '1'); } catch { /* private mode: may show again next time */ }
  useApp.getState().set({ quickStartOpen: true });
}

const close = () => useApp.getState().set({ quickStartOpen: false });

/** "Quick start: test it offline" card for the Me tab. */
export function QuickStartEntry() {
  const { t } = useTranslation();
  return (
    <button type="button" data-testid="open-quickstart" onClick={() => useApp.getState().set({ quickStartOpen: true })}
      className="flex min-h-[52px] items-center gap-3 rounded-card border border-border bg-surface px-[14px] py-3 text-left">
      <Plane size={20} strokeWidth={2.2} aria-hidden className="shrink-0 text-accent-text" />
      <span className="flex-1">
        <span className="block text-[15px] font-semibold text-text">{t('quickStart.entry')}</span>
        <span className="block text-[13px] text-text-2">{t('quickStart.entryHint')}</span>
      </span>
    </button>
  );
}

export function QuickStartScreen() {
  const { t } = useTranslation();
  const online = useApp((s) => s.online);
  const steps = ['airplane', 'search', 'route', 'help', 'done'] as const;

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="qs-title" data-testid="quickstart-screen"
      className="safe-top safe-bottom fixed inset-0 z-50 overflow-y-auto bg-bg px-4">
      <div className="mx-auto flex max-w-[520px] flex-col gap-4 pb-8 pt-3">
        <header className="flex items-center justify-between">
          <span className="grid h-11 w-11 place-items-center rounded-[12px] bg-accent-soft text-accent-text"><Rocket size={22} aria-hidden /></span>
          <button type="button" onClick={close} aria-label={t('quickStart.close')}
            className="grid h-11 w-11 place-items-center rounded-[12px] border border-border bg-surface text-text"><X size={20} aria-hidden /></button>
        </header>

        <div>
          <h2 id="qs-title" className="font-display text-[24px] font-bold leading-tight text-text">{t('quickStart.title')}</h2>
          <p className="mt-2 text-[15px] text-text-2">{t('quickStart.intro')}</p>
        </div>

        {/* Live: green as soon as the phone has no connection. */}
        <p role="status" data-testid="quickstart-status"
          className={`flex items-start gap-3 rounded-card border p-[14px] text-[15px] font-semibold ${online
            ? 'border-accent-soft-border bg-accent-soft text-warning'
            : 'border-success-soft-border bg-success-soft text-success-soft-text'}`}>
          {online ? <Plane size={20} aria-hidden className="mt-0.5 shrink-0" /> : <WifiOff size={20} aria-hidden className="mt-0.5 shrink-0" />}
          <span>{online ? t('quickStart.stillOnline') : t('quickStart.offlineNow')}</span>
        </p>

        <ol className="flex flex-col gap-2">
          {steps.map((s, i) => (
            <li key={s} className="flex gap-3 rounded-card border border-border bg-surface p-[14px]">
              <span aria-hidden className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-bg text-[13px] font-bold text-accent-text">{i + 1}</span>
              <span className="flex flex-col gap-1">
                <span className="text-[15px] font-semibold text-text">{t(`quickStart.${s}`)}</span>
                <span className="text-[13px] text-text-2">{t(`quickStart.${s}Hint`)}</span>
              </span>
            </li>
          ))}
        </ol>

        <p className="text-[13px] text-text-muted">{t('quickStart.sosNote')}</p>

        <button type="button" onClick={close} data-testid="quickstart-go"
          className="inline-flex h-14 items-center justify-center gap-2 rounded-[14px] bg-accent text-[17px] font-bold text-on-accent">
          {!online && <CheckCircle2 size={20} aria-hidden />}{online ? t('quickStart.go') : t('quickStart.goOffline')}
        </button>
        <button type="button" onClick={close} className="h-11 text-[14px] font-semibold text-text-2">{t('quickStart.later')}</button>
      </div>
    </div>
  );
}
