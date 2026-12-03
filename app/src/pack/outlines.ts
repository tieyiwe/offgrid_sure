/**
 * Simplified state outlines (from OSM boundary relations, built by pipeline/state_outlines.py),
 * used to tell exactly which state a point is in. Pack boxes alone overlap too much: Virginia's
 * center lies inside Maryland's box, Charleston WV inside Virginia's.
 *
 * The outlines are a separate lazy chunk (precached by the service worker, so they work offline).
 * Until they load, insideState() answers `undefined` and callers fall back to boxes.
 */

type Ring = [number, number][];
type Geometry = { type: 'Polygon'; coordinates: Ring[] } | { type: 'MultiPolygon'; coordinates: Ring[][] };

let outlines: Record<string, Geometry> | null = null;
let loading: Promise<void> | null = null;

/** Loads the outlines once; resolves when they're ready (or failed to load: boxes are used then). */
export function ensureOutlines(): Promise<void> {
  loading ??= import('./stateOutlines.json')
    .then((m) => { outlines = (m.default ?? m) as unknown as Record<string, Geometry>; })
    .catch(() => { loading = null; });
  return loading;
}

/** Test hook: set outlines directly. */
export function setOutlinesForTest(o: Record<string, Geometry> | null): void {
  outlines = o;
  loading = o ? Promise.resolve() : null;
}

/** Even-odd ray cast: is the point inside this ring? */
function inRing(ring: Ring, x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Inside the outer ring and outside every hole. */
const inPolygon = (rings: Ring[], x: number, y: number) => inRing(rings[0], x, y) && !rings.slice(1).some((h) => inRing(h, x, y));

/** True/false when the state's outline is known; undefined when it isn't (not loaded, or a state without one). */
export function insideState(id: string, lon: number, lat: number): boolean | undefined {
  const g = outlines?.[id];
  if (!g) return undefined;
  return g.type === 'Polygon' ? inPolygon(g.coordinates, lon, lat) : g.coordinates.some((p) => inPolygon(p, lon, lat));
}
