/**
 * Smooth location arrow. GPS gives about one fix per second; jumping the arrow to each fix
 * looks like skipping. Instead the arrow glides from where it is to the new fix over roughly
 * the time between fixes, and while navigating the camera moves in the same frame, so the
 * arrow and the map never drift apart.
 */
import { moveCamera, showPosition } from '../map/mapController';
import { distance, type LonLat } from '../routing/geo';

let shown: { p: LonLat; h: number } | null = null;
let from: { p: LonLat; h: number } | null = null;
let to: { p: LonLat; h: number } | null = null;
let startedAt = 0;
let duration = 1000;
let lastFixAt = 0;
let raf = 0;
let follow: () => boolean = () => false;

/** Shortest turn from a to b in degrees (-180..180]. */
const turn = (a: number, b: number) => ((((b - a) % 360) + 540) % 360) - 180;

function render(): void {
  if (!shown) return;
  showPosition(shown.p, shown.h);
  if (follow()) moveCamera(shown.p, shown.h);
}

function frame(): void {
  if (!from || !to) return;
  const k = Math.min(1, (performance.now() - startedAt) / duration);
  shown = {
    p: [from.p[0] + (to.p[0] - from.p[0]) * k, from.p[1] + (to.p[1] - from.p[1]) * k],
    h: (from.h + turn(from.h, to.h) * k + 360) % 360,
  };
  render();
  if (k < 1) raf = requestAnimationFrame(frame);
}

/** Moves the arrow to a new fix. `following` says whether the camera should track it. */
export function animatePuck(p: LonLat, heading: number, following: () => boolean): void {
  follow = following;
  const now = performance.now();
  cancelAnimationFrame(raf);
  // First fix, a long pause, or a big jump (e.g. GPS reacquired): place it directly.
  if (!shown || now - lastFixAt > 5000 || distance(shown.p, p) > 300) {
    shown = { p, h: heading };
    lastFixAt = now;
    render();
    return;
  }
  from = shown;
  to = { p, h: heading };
  startedAt = now;
  duration = Math.min(1500, Math.max(250, now - lastFixAt));
  lastFixAt = now;
  raf = requestAnimationFrame(frame);
}

/** Current arrow position (what the user sees), e.g. for re-centring. */
export const shownPuck = () => shown;
