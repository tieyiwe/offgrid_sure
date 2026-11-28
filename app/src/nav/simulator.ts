/**
 * Test helper: drives a fake GPS along the active route so navigation can be checked at a
 * desk. Shown only in development builds or with `?simulate=1` in the URL.
 */
import { bearing, type LonLat } from '../routing/geo';
import type { RouteIndex } from './progress';

export const simulationEnabled = import.meta.env.DEV || new URLSearchParams(location.search).has('simulate');

let timer: ReturnType<typeof setInterval> | undefined;

/** Feeds `onFix` a position every second, moving `speed` m/s along the route. */
export function startSimulation(index: RouteIndex, speed: number, onFix: (p: LonLat, heading: number) => void): void {
  stopSimulation();
  let along = 0;
  timer = setInterval(() => {
    along = Math.min(index.total, along + speed);
    let i = 1;
    while (i < index.coords.length - 1 && index.cum[i] < along) i++;
    const a = index.coords[i - 1];
    const b = index.coords[i];
    const seg = index.cum[i] - index.cum[i - 1];
    const t = seg === 0 ? 0 : (along - index.cum[i - 1]) / seg;
    onFix([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], bearing(a, b));
    if (along >= index.total) stopSimulation();
  }, 1000);
}

export function stopSimulation(): void {
  clearInterval(timer);
  timer = undefined;
}
