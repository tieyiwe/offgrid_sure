/** Navigation instruction card (top): 52 px accent maneuver icon, distance (Space Grotesk 26), street (15). */
import { useTranslation } from 'react-i18next';
import { formatDistance } from '../lib/format';
import { stepText } from '../lib/stepText';
import { useApp } from '../store/appStore';
import { maneuverIcon } from './icons';

export function NavCard() {
  const { t, i18n } = useTranslation();
  const nav = useApp((s) => s.nav);
  const route = useApp((s) => s.route);
  if (!nav || route.status !== 'ready') return null;
  const steps = route.route.steps;
  const arrived = nav.status === 'arrived';
  const step = arrived ? steps[steps.length - 1] : steps[nav.progress?.nextStep ?? 1] ?? steps[steps.length - 1];
  const Icon = maneuverIcon(step.maneuver, step.modifier);
  return (
    <div className="flex flex-col gap-2" data-testid="nav-card">
      <div role="status" aria-live="polite" className="flex items-center gap-3 rounded-card border border-border bg-bg p-3 shadow-lg shadow-black/40">
        <span className="grid h-[52px] w-[52px] shrink-0 place-items-center rounded-[14px] bg-accent text-on-accent" aria-hidden>
          <Icon size={30} strokeWidth={2.6} />
        </span>
        <div className="min-w-0 flex-1">
          {!arrived && nav.progress && (
            <p className="font-display text-[26px] font-bold leading-none text-text">{formatDistance(nav.progress.toNext, t, i18n.language)}</p>
          )}
          <p className="mt-1 truncate text-[15px] text-text-2">{arrived ? t('nav.arrived') : stepText(step, t)}</p>
        </div>
      </div>
      {(nav.rerouting || nav.rerouted) && (
        <p className="self-center rounded-chip border border-danger-soft-border bg-danger-soft px-4 py-2 text-[13px] font-semibold text-danger-soft-text">
          {nav.rerouting ? t('nav.rerouting') : t('nav.rerouted')}
        </p>
      )}
    </div>
  );
}
