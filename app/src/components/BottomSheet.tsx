/**
 * Draggable bottom sheet (phone, map tab), like native map apps: drag the handle down to see
 * more map, up to see more content. Three heights; it never grows taller than its content.
 */
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useApp } from '../store/appStore';

type Snap = 'peek' | 'half' | 'full';
const NAV_H = 72;

function snapHeight(s: Snap): number {
  const vh = window.innerHeight;
  if (s === 'peek') return 132;
  if (s === 'half') return Math.round(vh * 0.45);
  return vh - NAV_H - 96; // leave the search bar visible
}

export function BottomSheet({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const [snap, setSnap] = useState<Snap>('half');
  const [drag, setDrag] = useState<number | null>(null); // live max-height while dragging
  const start = useRef<{ y: number; h: number } | null>(null);
  /** The handle was dragged: the click that follows pointerup must not also cycle the height. */
  const dragged = useRef(false);
  const destination = useApp((s) => s.destination);
  const navigating = useApp((s) => s.nav !== null);

  // Sensible defaults as the context changes: show the route, keep the map big while driving.
  useEffect(() => setSnap(navigating ? 'peek' : 'half'), [navigating, destination]);

  const onDown = (e: React.PointerEvent) => {
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    start.current = { y: e.clientY, h: snapHeight(snap) };
    dragged.current = false;
  };
  const onMove = (e: React.PointerEvent) => {
    if (!start.current) return;
    if (Math.abs(start.current.y - e.clientY) > 6) dragged.current = true;
    const h = start.current.h + (start.current.y - e.clientY);
    setDrag(Math.max(snapHeight('peek') - 40, Math.min(snapHeight('full'), h)));
  };
  const onUp = () => {
    if (!start.current) return;
    const h = drag ?? start.current.h;
    start.current = null;
    setDrag(null);
    // Nearest snap height.
    const order: Snap[] = ['peek', 'half', 'full'];
    setSnap(order.reduce((best, s) => (Math.abs(snapHeight(s) - h) < Math.abs(snapHeight(best) - h) ? s : best)));
  };
  const cycle = () => {
    if (dragged.current) {
      dragged.current = false;
      return;
    }
    setSnap((s) => (s === 'peek' ? 'half' : s === 'half' ? 'full' : 'peek'));
  };

  return (
    <section aria-label={t('a11y.sheet')} data-snap={snap}
      className="rounded-t-sheet border-t border-border bg-bg px-4 pb-3 shadow-[0_-8px_24px_rgba(0,0,0,0.35)]">
      <button type="button" aria-label={t('sheet.resize')} onClick={cycle}
        onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}
        className="flex h-7 w-full touch-none items-center justify-center">
        <span aria-hidden className="h-1.5 w-10 rounded-chip bg-border" />
      </button>
      <div className={`overflow-y-auto overscroll-contain ${drag === null ? 'transition-[max-height] duration-200 ease-out' : ''}`}
        style={{ maxHeight: (drag ?? snapHeight(snap)) - 28 }}>
        {children}
      </div>
    </section>
  );
}
