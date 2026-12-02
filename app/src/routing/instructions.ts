/**
 * Turns a router path into map geometry and turn-by-turn steps (OSRM-like semantics:
 * each step is a maneuver at `location`, followed by `distance` metres along `name`).
 */
import { type RoadGraph, segmentCoords } from './graph';
import { bearing, distance, type LonLat, slicePolyline, turnAngle } from './geo';
import type { RouteResult } from './router';

/** `border`: crossing into another state (`region` names it) on a route joined across states. */
export type Maneuver = 'depart' | 'turn' | 'continue' | 'uturn' | 'arrive' | 'border';
export type Modifier = 'straight' | 'slight-left' | 'left' | 'sharp-left' | 'slight-right' | 'right' | 'sharp-right' | 'uturn';

export interface RouteStep {
  maneuver: Maneuver;
  modifier: Modifier;
  /** Street travelled after the maneuver ('' when unnamed). */
  name: string;
  /** Metres from this maneuver to the next one. */
  distance: number;
  location: LonLat;
  /** State entered, for `border` steps. */
  region?: string;
}

export interface RouteGeometry {
  coordinates: LonLat[];
  steps: RouteStep[];
}

export function modifierFor(angle: number): Modifier {
  const a = Math.abs(angle);
  const side = angle < 0 ? 'left' : 'right';
  if (a < 20) return 'straight';
  if (a < 50) return `slight-${side}`;
  if (a < 125) return side;
  if (a < 165) return `sharp-${side}`;
  return 'uturn';
}

interface Piece {
  coords: LonLat[];
  name: string;
  length: number;
}

/** Bearing of the first ~25 m of a line (more stable than the first tiny piece). */
function headingAtStart(coords: LonLat[]): number {
  const probe = slicePolyline(coords, 0, 25);
  return bearing(probe[0], probe[probe.length - 1]);
}

function headingAtEnd(coords: LonLat[], length: number): number {
  const probe = slicePolyline(coords, Math.max(0, length - 25), length);
  return bearing(probe[0], probe[probe.length - 1]);
}

export function buildGeometry(g: RoadGraph, result: RouteResult, start: LonLat, end: LonLat): RouteGeometry {
  const pieces: Piece[] = result.legs.map((leg) => {
    let coords = segmentCoords(g, leg.seg);
    const len = g.segLength[leg.seg];
    let from = leg.from;
    let to = leg.to;
    if (leg.reversed) {
      coords = coords.slice().reverse();
      from = len - from;
      to = len - to;
    }
    return { coords: slicePolyline(coords, from, to), name: g.names[g.segName[leg.seg]] ?? '', length: Math.abs(to - from) };
  });

  const coordinates: LonLat[] = [start];
  for (const p of pieces) {
    for (const c of p.coords) {
      const last = coordinates[coordinates.length - 1];
      if (last[0] !== c[0] || last[1] !== c[1]) coordinates.push(c);
    }
  }
  if (distance(coordinates[coordinates.length - 1], end) > 0.5) coordinates.push(end);

  const steps: RouteStep[] = [];
  const first = pieces[0];
  steps.push({ maneuver: 'depart', modifier: 'straight', name: first?.name ?? '', distance: 0, location: first?.coords[0] ?? start });
  for (let i = 0; i < pieces.length; i++) {
    const cur = pieces[i];
    const step = steps[steps.length - 1];
    if (i > 0) {
      const prev = pieces[i - 1];
      const angle = turnAngle(headingAtEnd(prev.coords, prev.length), headingAtStart(cur.coords));
      const modifier = modifierFor(angle);
      const nameChanged = cur.name !== step.name;
      // A slight bend that stays on the same street is not an instruction.
      const bendOnSameRoad = !nameChanged && (modifier === 'slight-left' || modifier === 'slight-right');
      // Ignore tiny connector pieces (e.g. split dual carriageway nodes) for turn decisions.
      if ((nameChanged || modifier !== 'straight') && !bendOnSameRoad && cur.length > 3) {
        steps.push({
          maneuver: modifier === 'uturn' ? 'uturn' : modifier === 'straight' ? 'continue' : 'turn',
          modifier,
          name: cur.name,
          distance: 0,
          location: cur.coords[0],
        });
      }
    }
    steps[steps.length - 1].distance += cur.length;
  }
  steps.push({ maneuver: 'arrive', modifier: 'straight', name: '', distance: 0, location: end });
  return { coordinates, steps: mergeShortSteps(steps) };
}

/** Collapses a same-named "turn" that follows within 15 m (zig-zags at junction nodes). */
function mergeShortSteps(steps: RouteStep[]): RouteStep[] {
  const out: RouteStep[] = [];
  for (const s of steps) {
    const prev = out[out.length - 1];
    if (prev && s.maneuver !== 'arrive' && prev.maneuver !== 'depart' && prev.distance < 15 && prev.name === s.name) {
      prev.distance += s.distance;
      continue;
    }
    out.push({ ...s });
  }
  return out;
}
