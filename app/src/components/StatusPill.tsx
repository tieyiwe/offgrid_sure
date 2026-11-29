/**
 * Top-right status pill. Green "Offline ready · State" when you (or the map centre) are inside
 * an installed state; amber "No map for this area" when you are outside all of them.
 */
import { useTranslation } from 'react-i18next';
import { bboxContains } from '../pack/manifest';
import { useApp } from '../store/appStore';

export function StatusPill() {
  const { t } = useTranslation();
  const pack = useApp((s) => s.pack);
  const position = useApp((s) => s.position);
  const center = useApp((s) => s.mapCenter);
  const at = position ?? center;
  const regions = pack.status === 'ready' ? pack.regions : [];
  // Smallest state containing the point (border buffers overlap).
  const here = at ? regions.filter((r) => bboxContains(r.manifest, at[0], at[1]))
    .sort((a, b) => (a.manifest.bbox[2] - a.manifest.bbox[0]) * (a.manifest.bbox[3] - a.manifest.bbox[1])
      - (b.manifest.bbox[2] - b.manifest.bbox[0]) * (b.manifest.bbox[3] - b.manifest.bbox[1]))[0] : undefined;
  const state = pack.status !== 'ready' ? 'none' : here || !position ? 'ok' : 'outside';
  const tone = state === 'ok' ? 'border-success-soft-border bg-success-soft text-success-soft-text'
    : state === 'outside' ? 'border-accent-soft-border bg-accent-soft text-warning'
    : 'border-danger-soft-border bg-danger-soft text-danger-soft-text';
  const dot = state === 'ok' ? 'bg-success' : state === 'outside' ? 'bg-warning' : 'bg-danger';
  const label = state === 'ok' ? t('status.ready', { region: (here ?? regions[0]).manifest.name })
    : state === 'outside' ? t('status.noMapHere')
    : t(pack.status === 'checking' ? 'status.loading' : 'status.noPack');
  return (
    <div role="status" data-testid="status-pill" className={`inline-flex h-9 items-center gap-2 rounded-chip border px-3 text-[13px] font-semibold ${tone}`}>
      <span aria-hidden className={`h-2 w-2 rounded-full ${dot}`} />
      {label}
    </div>
  );
}
