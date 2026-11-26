/**
 * Responsive layout from SPEC section 1 (breakpoints 600 px and 1024 px):
 *  - phone:      portrait < 600 px wide -> full map + bottom sheet + bottom nav
 *  - landscape:  phone in landscape (short side < 600) -> side panel, nav inside the panel
 *  - tablet:     >= 600 px wide (and not a phone in landscape) -> nav rail + split view
 */
import { useSyncExternalStore } from 'react';

export type Layout = 'phone' | 'landscape' | 'tablet';

function compute(): Layout {
  const w = window.innerWidth;
  const h = window.innerHeight;
  if (w < 600) return 'phone';
  if (Math.min(w, h) < 600 && w > h) return 'landscape';
  return 'tablet';
}

function subscribe(cb: () => void): () => void {
  window.addEventListener('resize', cb);
  window.addEventListener('orientationchange', cb);
  return () => {
    window.removeEventListener('resize', cb);
    window.removeEventListener('orientationchange', cb);
  };
}

export function useLayout(): Layout {
  return useSyncExternalStore(subscribe, compute);
}

/** Panel width on split layouts: 360 px, widening to 420 px on large tablets. */
export const panelWidth = () => (window.innerWidth >= 1024 ? 420 : 360);
