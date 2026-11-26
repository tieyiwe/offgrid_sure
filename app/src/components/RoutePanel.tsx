/**
 * Destination + route panel: Route here, live on-device result, drive/walk toggle and the
 * turn-by-turn step list. Phase 2 turns this into the full navigation screen.
 */
import type { TFunction } from 'i18next';
import { MapPin } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { clearAll, computeRoute } from '../lib/actions';
import { formatDistance, formatDuration } from '../lib/format';
import type { RouteStep } from '../routing/instructions';
import { useApp } from '../store/appStore';
import { maneuverIcon } from './icons';
import { ModeToggle } from './ModeToggle';

export function stepText(step: RouteStep, t: TFunction): string {
  const name = step.name;
  switch (step.maneuver) {
    case 'depart': return name ? t('route.maneuver.depart', { name }) : t('route.maneuver.departUnnamed');
    case 'arrive': return t('route.maneuver.arrive');
    case 'uturn': return t('route.maneuver.uturn');
    case 'continue': return t('route.maneuver.continue', { name: name || t('route.unnamedRoad') });
    default: {
      const modifier = t(`route.modifier.${step.modifier}`);
      return name ? t('route.maneuver.turn', { modifier, name }) : t('route.maneuver.turnUnnamed', { modifier });
    }
  }
}

export function RoutePanel() {
  const { t, i18n } = useTranslation();
  const destination = useApp((s) => s.destination);
  const route = useApp((s) => s.route);
  const mode = useApp((s) => s.mode);
  const position = useApp((s) => s.position);
  if (!destination) return null;

  return (
    <section className="flex flex-col gap-3" aria-label={t('route.title')} data-testid="route-panel">
      <div className="flex items-center gap-3 rounded-card border border-accent-soft-border bg-accent-soft p-[14px]">
        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-[12px] bg-accent text-on-accent" aria-hidden>
          <MapPin size={22} strokeWidth={2.4} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[15px] font-semibold text-text">{destination.name}</p>
          <p className="truncate text-[13px] text-accent-soft-text">{destination.subtitle}</p>
        </div>
      </div>
      <p className="text-[13px] text-text-muted">
        {t('route.from')}: {position ? t('route.myLocation') : t('route.mapCenter')}
      </p>
      <ModeToggle mode={mode} onChange={(m) => void (route.status === 'idle' ? useApp.getState().set({ mode: m }) : computeRoute(m))} />

      {route.status === 'idle' && (
        <button type="button" onClick={() => void computeRoute()} data-testid="route-go"
          className="h-14 rounded-[14px] bg-accent text-[16px] font-bold text-on-accent">
          {t('route.go')}
        </button>
      )}
      {route.status === 'calculating' && <p role="status" className="py-3 text-center text-text-2">{t('route.calculating')}</p>}
      {route.status === 'error' && (
        <p role="alert" className="rounded-[12px] border border-danger-soft-border bg-danger-soft p-3 text-[13px] text-danger-soft-text">
          {['no-road-near-start', 'no-road-near-end', 'no-route'].includes(route.error)
            ? t(`route.error.${route.error}`)
            : t('route.error.generic', { error: route.error })}
        </p>
      )}
      {route.status === 'ready' && (
        <>
          <div className="flex items-baseline justify-between" data-testid="route-summary">
            <span className="font-display text-[24px] font-bold text-text">{formatDuration(route.route.duration, t)}</span>
            <span className="text-[15px] font-semibold text-text-2">{formatDistance(route.route.distance, t, i18n.language)}</span>
          </div>
          <p className="inline-flex items-center gap-2 text-[12px] text-success-soft-text">
            <span aria-hidden className="h-2 w-2 rounded-full bg-success" />
            {t('route.computed', { ms: Math.round(route.route.computeMs) })}
          </p>
          <h3 className="label-caps mt-1">{t('route.steps')}</h3>
          <ol className="flex flex-col gap-1" data-testid="route-steps">
            {route.route.steps.map((s, i) => {
              const Icon = maneuverIcon(s.maneuver, s.modifier);
              return (
                <li key={i} className="flex items-center gap-3 rounded-[12px] bg-surface px-3 py-2">
                  <Icon size={20} strokeWidth={2.2} className="shrink-0 text-accent-text" aria-hidden />
                  <span className="min-w-0 flex-1 text-[15px] text-text">{stepText(s, t)}</span>
                  {s.distance > 0 && <span className="shrink-0 text-[13px] font-semibold text-text-2">{formatDistance(s.distance, t, i18n.language)}</span>}
                </li>
              );
            })}
          </ol>
        </>
      )}
      <button type="button" onClick={clearAll} className="h-12 rounded-[12px] border border-border bg-surface text-[15px] font-semibold text-text-2">
        {t('route.end')}
      </button>
    </section>
  );
}
