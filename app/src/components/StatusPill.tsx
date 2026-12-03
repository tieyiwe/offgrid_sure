/**
 * Top-right status pill. Green "Offline ready · State" when the map shows an installed state;
 * amber "No map for this area" when you are outside all of them.
 *
 * Tapping it opens "Your maps": every state on the phone, the one on screen ticked. Tap a
 * state to jump there; "Add another state" opens the maps tab.
 */
import { Check, ChevronDown, Plus } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { goGetMap } from '../lib/actions';
import { fitRegion } from '../map/mapController';
import { pauseFollowing } from '../nav/navigator';
import { showToast } from '../lib/backNav';
import { bboxContains, rankByPoint } from '../pack/manifest';
import { ensureOutlines } from '../pack/outlines';
import { type Region, useApp } from '../store/appStore';

/** Best-guess installed state at the point (state boxes overlap; see rankByPoint). */
function regionAt(regions: Region[], at: [number, number] | null): Region | undefined {
  if (!at) return undefined;
  return rankByPoint(regions, (r) => r.manifest, at[0], at[1])[0];
}

export function StatusPill() {
  const { t } = useTranslation();
  const pack = useApp((s) => s.pack);
  const position = useApp((s) => s.position);
  const center = useApp((s) => s.mapCenter);
  const [open, setOpen] = useState(false);
  // The state last picked in this list. It stays "the one on screen" while the map center is in its
  // box, so picking Virginia shows Virginia even though Maryland's box overlaps Virginia's center.
  const [picked, setPicked] = useState<string | null>(null);
  // Exact state outlines load lazily; re-render once they're in so the label uses them.
  const [, setOutlinesReady] = useState(false);
  useEffect(() => { void ensureOutlines().then(() => setOutlinesReady(true)); }, []);
  const box = useRef<HTMLDivElement>(null);
  const regions = pack.status === 'ready' ? pack.regions : [];
  // The state on screen (after switching maps, that's the one you jumped to), else where you are.
  const chosen = regions.find((r) => r.manifest.id === picked);
  const here = (chosen && center && bboxContains(chosen.manifest, center[0], center[1]) ? chosen : undefined)
    ?? regionAt(regions, center) ?? regionAt(regions, position);
  // Amber means where YOU are has no map (SPEC), even while looking at another state's map.
  const mine = position ? regionAt(regions, position) : null;
  const state = pack.status !== 'ready' ? 'none' : !position || mine ? 'ok' : 'outside';

  // Close the list on a tap elsewhere or Escape.
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', esc); };
  }, [open]);

  const tone = state === 'ok' ? 'border-success-soft-border bg-success-soft text-success-soft-text'
    : state === 'outside' ? 'border-accent-soft-border bg-accent-soft text-warning'
    : 'border-danger-soft-border bg-danger-soft text-danger-soft-text';
  const dot = state === 'ok' ? 'bg-success' : state === 'outside' ? 'bg-warning' : 'bg-danger';
  const label = state === 'ok' ? t('status.ready', { region: (here ?? regions[0]).manifest.name })
    : state === 'outside' ? t('status.noMapHere')
    : t(pack.status === 'checking' ? 'status.loading' : 'status.noPack');
  const pill = `inline-flex h-9 items-center gap-2 rounded-chip border px-3 text-[13px] font-semibold ${tone}`;

  if (pack.status !== 'ready') {
    return <div role="status" data-testid="status-pill" className={pill}><span aria-hidden className={`h-2 w-2 rounded-full ${dot}`} />{label}</div>;
  }

  const pick = (r: Region) => {
    setOpen(false);
    setPicked(r.manifest.id);
    pauseFollowing(); // while navigating, the camera would otherwise snap straight back to you
    useApp.getState().set({ searchOpen: false });
    fitRegion(r.manifest.bbox);
    showToast(t('maps.showing', { region: r.manifest.name }));
  };

  return (
    <div ref={box} className="relative flex flex-col items-end">
      <button type="button" data-testid="status-pill" aria-haspopup="listbox" aria-expanded={open}
        aria-label={`${label}. ${t('maps.switch')}`} onClick={() => setOpen((o) => !o)} className={`${pill} min-h-[44px] h-auto`}>
        <span aria-hidden className={`h-2 w-2 rounded-full ${dot}`} />
        {label}
        {regions.length > 1 && <span className="rounded-chip bg-black/15 px-1.5 text-[11px]">{regions.length}</span>}
        <ChevronDown size={16} strokeWidth={2.4} aria-hidden className={open ? 'rotate-180 transition' : 'transition'} />
      </button>
      {open && (
        <div data-testid="map-switcher" className="anim-slide absolute right-0 top-full z-50 mt-2 w-[min(280px,calc(100vw-32px))] rounded-card border border-border bg-bg p-2 shadow-xl shadow-black/40">
          <p className="label-caps px-2 pb-1 pt-1">{t('maps.yours', { count: regions.length })}</p>
          <ul role="listbox" aria-label={t('maps.yours', { count: regions.length })}>
            {[...regions].sort((a, b) => a.manifest.name.localeCompare(b.manifest.name)).map((r) => (
              <li key={r.manifest.id}>
                <button type="button" role="option" aria-selected={r === here} onClick={() => pick(r)}
                  data-testid={`switch-${r.manifest.id}`}
                  className={`flex min-h-[48px] w-full items-center gap-3 rounded-[10px] px-2 text-left text-[15px] ${r === here ? 'bg-surface font-semibold text-text' : 'text-text-2'}`}>
                  <span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-full bg-success" />
                  <span className="min-w-0 flex-1 truncate">{r.manifest.name}</span>
                  {r === here && <Check size={18} strokeWidth={2.4} className="text-accent-text" aria-hidden />}
                </button>
              </li>
            ))}
          </ul>
          {regions.length > 1 && <p className="px-2 pb-1 pt-1 text-[12px] leading-snug text-text-muted">{t('maps.allWork')}</p>}
          <button type="button" onClick={() => { setOpen(false); goGetMap(); }}
            className="mt-1 flex min-h-[48px] w-full items-center gap-3 rounded-[10px] border-t border-border px-2 text-left text-[15px] font-semibold text-accent-text">
            <Plus size={18} strokeWidth={2.4} aria-hidden /> {t('maps.addAnother')}
          </button>
        </div>
      )}
    </div>
  );
}
