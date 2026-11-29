/** Bottom sheet while navigating: ETA, remaining distance, arrival time, re-center, mute, end. */
import { LocateFixed, Volume2, VolumeX } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { clearAll } from '../lib/actions';
import { formatDistance, formatDuration } from '../lib/format';
import { recenter, toggleMute } from '../nav/navigator';
import { useApp } from '../store/appStore';
import { LocationPrompt } from './LocationPrompt';

export function NavSheet() {
  const { t, i18n } = useTranslation();
  const nav = useApp((s) => s.nav);
  const route = useApp((s) => s.route);
  const destination = useApp((s) => s.destination);
  if (!nav || route.status !== 'ready') return null;
  const total = route.route.distance;
  const remaining = nav.progress?.remaining ?? total;
  const secondsLeft = route.route.duration * (total > 0 ? remaining / total : 0);
  const eta = new Date(Date.now() + secondsLeft * 1000).toLocaleTimeString(i18n.language, { hour: 'numeric', minute: '2-digit' });
  const btn = 'flex h-[52px] items-center justify-center gap-2 rounded-[12px] border text-[15px] font-semibold';

  return (
    <section className="flex flex-col gap-3" aria-label={t('route.title')} data-testid="nav-sheet">
      <LocationPrompt />
      {nav.status === 'arrived' ? (
        <p className="font-display text-[24px] font-bold text-text">{t('nav.arrived')}</p>
      ) : (
        <div className="flex items-baseline justify-between">
          <span className="font-display text-[24px] font-bold text-text">{formatDuration(secondsLeft, t)}</span>
          <span className="text-[15px] font-semibold text-text-2">
            {formatDistance(remaining, t, i18n.language)} · {t('nav.eta', { time: eta })}
          </span>
        </div>
      )}
      <p className="truncate text-[13px] text-text-muted">{destination?.name}</p>
      <div className="grid grid-cols-3 gap-2">
        <button type="button" onClick={recenter} disabled={nav.following} aria-label={t('nav.recenter')}
          className={`${btn} border-border bg-surface ${nav.following ? 'text-text-muted opacity-50' : 'text-info'}`}>
          <LocateFixed size={20} strokeWidth={2.2} aria-hidden />
          <span className="sr-only sm:not-sr-only">{t('nav.recenter')}</span>
        </button>
        <button type="button" onClick={toggleMute} aria-pressed={nav.muted} aria-label={nav.muted ? t('nav.unmute') : t('nav.mute')}
          className={`${btn} border-border bg-surface text-text-2`}>
          {nav.muted ? <VolumeX size={20} strokeWidth={2.2} aria-hidden /> : <Volume2 size={20} strokeWidth={2.2} aria-hidden />}
          <span className="sr-only sm:not-sr-only">{nav.muted ? t('nav.unmute') : t('nav.mute')}</span>
        </button>
        <button type="button" onClick={clearAll} data-testid="nav-end"
          className={`${btn} border-danger-soft-border bg-danger-soft text-danger-soft-text`}>
          {t('nav.end')}
        </button>
      </div>
      {nav.simulating && <p data-testid="sim-note" className="text-[12px] text-text-muted">{t('nav.simulatingNote')}</p>}
    </section>
  );
}
