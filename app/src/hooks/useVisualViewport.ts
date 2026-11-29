/**
 * Exposes the visible height (minus the on-screen keyboard) as the CSS variable --vvh.
 * Android Chrome also resizes the layout (interactive-widget=resizes-content); iOS Safari
 * doesn't, so the visual viewport is the reliable source on both.
 */
import { useEffect } from 'react';

export function useVisualViewport(): void {
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const update = () => document.documentElement.style.setProperty('--vvh', `${Math.round(vv.height + vv.offsetTop)}px`);
    update();
    vv.addEventListener('resize', update);
    vv.addEventListener('scroll', update);
    return () => {
      vv.removeEventListener('resize', update);
      vv.removeEventListener('scroll', update);
    };
  }, []);
}
