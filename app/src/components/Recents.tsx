/** Recently routed destinations (on-device only). Tap to route there again. */
import { Clock } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { chooseDestination } from '../lib/actions';
import { clearRecents } from '../lib/recents';
import { useApp } from '../store/appStore';

export function Recents() {
  const { t } = useTranslation();
  const recents = useApp((s) => s.recents);
  if (recents.length === 0) return null;
  return (
    <section aria-label={t('recents.title')} className="flex flex-col gap-2" data-testid="recents">
      <div className="flex items-center justify-between">
        <h3 className="label-caps">{t('recents.title')}</h3>
        <button type="button" onClick={() => useApp.getState().set({ recents: clearRecents() })}
          className="h-11 px-2 text-[13px] font-semibold text-accent-text">
          {t('recents.clear')}
        </button>
      </div>
      <ul className="flex flex-col gap-2">
        {recents.map((r) => (
          <li key={`${r.point[0]},${r.point[1]}`}>
            <button type="button" onClick={() => chooseDestination({ name: r.name, subtitle: r.subtitle, point: r.point })}
              className="flex min-h-[56px] w-full items-center gap-3 rounded-card border border-border bg-surface px-[14px] py-2 text-left">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-[12px] bg-surface-2 text-text-2" aria-hidden>
                <Clock size={20} strokeWidth={2.2} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[15px] font-semibold text-text">{r.name}</span>
                {r.subtitle && <span className="block truncate text-[13px] text-text-2">{r.subtitle}</span>}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
