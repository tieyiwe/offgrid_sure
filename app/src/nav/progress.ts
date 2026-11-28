/**
 * Live progress along an active route: where the user is on the line, how far to the next
 * maneuver, how much remains, and whether they have left the route (-> reroute).
 * Pure functions so they can be unit-tested and driven by real GPS or the simulator.
 */
import { bearing, distance, type LonLat, projectOnPiece } from '../routing/geo';
import type { RouteStep } from '../routing/instructions';

export interface RouteIndex {
  coords: LonLat[];
  /** Cumulative metres at each coordinate. */
  cum: number[];
  /** Metres along the route where each step's maneuver happens. */
  stepAt: number[];
  total: number;
}

export interface Progress {
  /** Metres travelled along the route. */
  along: number;
  /** Metres between the fix and the route line. */
  offRoute: number;
  /** The fix snapped onto the route line. */
  snapped: LonLat;
  /** Direction of travel of the route at the snapped point (degrees). */
  routeBearing: number;
  /** Index into steps of the next maneuver ahead. */
  nextStep: number;
  /** Metres to that maneuver. */
  toNext: number;
  /** Metres to the destination. */
  remaining: number;
}

interface Hit { along: number; offRoute: number; snapped: LonLat; piece: number }

function nearestOnLine(index: RouteIndex, p: LonLat, from = 0, to = index.coords.length - 1): Hit {
  const { coords, cum } = index;
  let best: Hit = { along: 0, offRoute: Infinity, snapped: coords[0], piece: 0 };
  for (let i = Math.max(1, from); i <= to; i++) {
    const { point, t } = projectOnPiece(p, coords[i - 1], coords[i]);
    const d = distance(p, point);
    if (d < best.offRoute) best = { along: cum[i - 1] + (cum[i] - cum[i - 1]) * t, offRoute: d, snapped: point, piece: i };
  }
  return best;
}

export function indexRoute(coords: LonLat[], steps: RouteStep[]): RouteIndex {
  const cum = [0];
  for (let i = 1; i < coords.length; i++) cum.push(cum[i - 1] + distance(coords[i - 1], coords[i]));
  const index: RouteIndex = { coords, cum, stepAt: [], total: cum[cum.length - 1] };
  // Steps are in route order, so search forward from the previous one (handles routes that cross themselves).
  let from = 1;
  for (const s of steps) {
    if (s.maneuver === 'arrive') {
      index.stepAt.push(index.total);
      continue;
    }
    const hit = nearestOnLine(index, s.location, from);
    index.stepAt.push(hit.along);
    from = Math.max(1, hit.piece);
  }
  return index;
}

/**
 * Locate a GPS fix on the route. `lastAlong` (previous progress) keeps matching local and
 * forward-moving, so a route that doubles back on itself is not confused.
 */
export function locate(index: RouteIndex, p: LonLat, lastAlong = 0): Progress {
  const { cum, coords } = index;
  // Search a window from 150 m behind to 2 km ahead of the last known position first.
  let lo = 1;
  while (lo < coords.length - 1 && cum[lo] < lastAlong - 150) lo++;
  let hi = lo;
  while (hi < coords.length - 1 && cum[hi] < lastAlong + 2000) hi++;
  let hit = nearestOnLine(index, p, lo, hi);
  if (hit.offRoute > 50) {
    const global = nearestOnLine(index, p);
    if (global.offRoute < hit.offRoute) hit = global;
  }
  const piece = Math.min(Math.max(hit.piece, 1), coords.length - 1);
  let nextStep = index.stepAt.findIndex((at, i) => i > 0 && at > hit.along + 3);
  if (nextStep === -1) nextStep = index.stepAt.length - 1;
  return {
    along: hit.along,
    offRoute: hit.offRoute,
    snapped: hit.snapped,
    routeBearing: bearing(coords[piece - 1], coords[piece]),
    nextStep,
    toNext: Math.max(0, index.stepAt[nextStep] - hit.along),
    remaining: Math.max(0, index.total - hit.along),
  };
}
