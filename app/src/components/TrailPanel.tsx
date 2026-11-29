/**
 * Breadcrumb trail: record the path you take, see it on the map (dotted blue), and
 * backtrack to where you started.
 */
import { Circle, Footprints, Square, Trash2, Undo2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { goToPlace } from '../lib/actions';
import { formatDistance, formatDuration } from '../lib/format';
import { EMPTY_TRAIL, saveTrail, type Trail } from '../lib/trail';
import { showTrail } from '../map/mapController';
import { useApp } from '../store/appStore';
import { PanelHeader } from './PanelHeader';

function setTrail(trail: Trail): void {
  saveTrail(trail);
  showTrail(trail.points);
  useApp.getState().set({ trail });
}

export function TrailPanel() {
  const { t, i18n } = useTranslation();
  const trail = useApp((s) => s.trail);
  const position = useApp((s) => s.position);
  const elapsed = trail.startedAt ? (Date.now() - trail.startedAt) / 1000 : 0;
  const start = trail.points[0];

  const toggle = () =>
    trail.recording
      ? setTrail({ ...trail, recording: false })
      : setTrail({ ...trail, recording: true, startedAt: trail.startedAt ?? Date.now(), points: position && trail.points.length === 0 ? [position] : trail.points });

  return (
    <section className="flex flex-col gap-3" aria-label={t('nav.trail')} data-testid="trail-panel">
      <PanelHeader title={t('trail.title')} />
      <p className="text-[13px] text-text-2">{t('trail.intro')}</p>
      <button type="button" onClick={toggle} data-testid="trail-toggle"
        className={`flex h-14 items-center justify-center gap-2 rounded-[14px] text-[16px] font-bold ${
          trail.recording ? 'border border-danger-soft-border bg-danger-soft text-danger-soft-text' : 'bg-accent text-on-accent'}`}>
        {trail.recording ? <Square size={20} strokeWidth={2.4} aria-hidden /> : <Circle size={20} strokeWidth={2.4} aria-hidden />}
        {trail.recording ? t('trail.stop') : t(trail.points.length ? 'trail.resume' : 'trail.start')}
      </button>
      {trail.recording && (
        <p role="status" className="inline-flex items-center gap-2 text-[13px] text-success-soft-text">
          <span aria-hidden className="h-2 w-2 animate-pulse rounded-full bg-success" />
          {position ? t('trail.recording') : t('trail.waitingGps')}
        </p>
      )}
      <div className="grid grid-cols-2 gap-2">
        <div className="rounded-card border border-border bg-surface p-[14px]">
          <p className="label-caps">{t('trail.distance')}</p>
          <p className="mt-1 font-display text-[24px] font-bold text-text">{formatDistance(trail.length, t, i18n.language)}</p>
        </div>
        <div className="rounded-card border border-border bg-surface p-[14px]">
          <p className="label-caps">{t('trail.time')}</p>
          <p className="mt-1 font-display text-[24px] font-bold text-text">{trail.startedAt ? formatDuration(elapsed, t) : '–'}</p>
        </div>
      </div>
      <button type="button" disabled={!start} data-testid="trail-backtrack"
        onClick={() => start && goToPlace({ name: t('trail.startPoint'), subtitle: t('trail.backtrackSub'), point: start }, 'walk')}
        className="flex h-[52px] items-center justify-center gap-2 rounded-[12px] border border-info-soft-border bg-info-soft text-[15px] font-semibold text-info-soft-text disabled:opacity-40">
        <Undo2 size={20} strokeWidth={2.2} aria-hidden />
        {t('trail.backtrack')}
      </button>
      <button type="button" disabled={trail.points.length === 0}
        onClick={() => window.confirm(t('trail.clearConfirm')) && setTrail(EMPTY_TRAIL)}
        className="flex h-12 items-center justify-center gap-2 rounded-[12px] border border-border bg-surface text-[15px] font-semibold text-text-2 disabled:opacity-40">
        <Trash2 size={18} strokeWidth={2.2} aria-hidden />
        {t('trail.clear')}
      </button>
      <p className="inline-flex items-center gap-2 text-[12px] text-text-muted">
        <Footprints size={14} aria-hidden /> {t('trail.privacy')}
      </p>
    </section>
  );
}
