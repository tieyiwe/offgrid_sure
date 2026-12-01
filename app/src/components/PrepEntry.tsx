/** Home-sheet entry to Emergency Prep Mode: shows whether it's on and how ready the phone is. */
import { ChevronRight, ShieldCheck } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { readiness, readinessScore } from '../lib/prepState';
import { bboxContains } from '../pack/manifest';
import { useApp } from '../store/appStore';

export function PrepEntry() {
  const { t } = useTranslation();
  const prep = useApp((s) => s.prep);
  const profile = useApp((s) => s.profile);
  const pack = useApp((s) => s.pack);
  const position = useApp((s) => s.position);
  const positionError = useApp((s) => s.positionError);
  const packUpdates = useApp((s) => s.packUpdates);
  const regions = pack.status === 'ready' ? pack.regions : [];
  const where = position ?? profile.home?.point ?? null;
  // Battery and storage are checked on the Prep screen itself (they need async browser APIs).
  const score = readinessScore(readiness({
    profile, prep, persisted: null, battery: null,
    mapCovers: where ? regions.some((r) => bboxContains(r.manifest, where[0], where[1])) : regions.length > 0,
    updateWaiting: Object.values(packUpdates).some((u) => u.status === 'available'),
    locationOk: position !== null && positionError === null,
  }));
  return (
    <button type="button" onClick={() => useApp.getState().set({ prepOpen: true })} data-testid="open-prep"
      className={`flex min-h-[60px] items-center gap-3 rounded-card border p-3 text-left ${
        prep.active ? 'border-accent-soft-border bg-accent-soft' : 'border-border bg-surface'}`}>
      <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-[10px] ${prep.active ? 'bg-accent text-on-accent' : 'bg-surface-2 text-accent-text'}`} aria-hidden>
        <ShieldCheck size={22} strokeWidth={2.2} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] font-bold text-text">{t('prep.homeTitle')}</span>
        <span className="block text-[12px] text-text-2">
          {prep.active ? t('prep.homeOn', { done: score.done, total: score.total }) : t('prep.homeOff')}
        </span>
      </span>
      <ChevronRight size={20} className="shrink-0 text-text-muted" aria-hidden />
    </button>
  );
}
