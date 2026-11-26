/** Small geodesy helpers shared by routing, search and the UI. Coordinates are [lon, lat]. */

export type LonLat = [number, number];

const R = 6371008.8;
const toRad = (d: number) => (d * Math.PI) / 180;
const toDeg = (r: number) => (r * 180) / Math.PI;

/** Great-circle distance in metres. Matches the haversine used in the pipeline. */
export function distance(a: LonLat, b: LonLat): number {
  const p1 = toRad(a[1]);
  const p2 = toRad(b[1]);
  const dp = p2 - p1;
  const dl = toRad(b[0] - a[0]);
  const h = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** Initial bearing from a to b in degrees, 0 = north, clockwise. */
export function bearing(a: LonLat, b: LonLat): number {
  const p1 = toRad(a[1]);
  const p2 = toRad(b[1]);
  const dl = toRad(b[0] - a[0]);
  const y = Math.sin(dl) * Math.cos(p2);
  const x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl);
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

/**
 * Project point p onto segment a-b using a local equirectangular approximation
 * (accurate to well under a metre for road pieces). Returns the projected point and t in [0, 1].
 */
export function projectOnPiece(p: LonLat, a: LonLat, b: LonLat): { point: LonLat; t: number } {
  const k = Math.cos(toRad(p[1]));
  const ax = a[0] * k, ay = a[1];
  const dx = b[0] * k - ax, dy = b[1] - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] * k - ax) * dx + (p[1] - ay) * dy) / len2));
  return { point: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], t };
}

/** Length of a polyline in metres. */
export function lineLength(coords: LonLat[]): number {
  let sum = 0;
  for (let i = 1; i < coords.length; i++) sum += distance(coords[i - 1], coords[i]);
  return sum;
}

/** The part of a polyline between two distances (metres) from its start. */
export function slicePolyline(coords: LonLat[], from: number, to: number): LonLat[] {
  const out: LonLat[] = [];
  let walked = 0;
  for (let i = 1; i < coords.length; i++) {
    const a = coords[i - 1];
    const b = coords[i];
    const len = distance(a, b);
    const start = walked;
    const end = walked + len;
    const lerp = (d: number): LonLat => {
      const t = len === 0 ? 0 : (d - start) / len;
      return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    };
    if (out.length === 0 && from <= end) out.push(lerp(Math.max(from, start)));
    if (out.length > 0) {
      if (to <= end) {
        out.push(lerp(to));
        return out;
      }
      out.push(b);
    }
    walked = end;
  }
  if (out.length === 0) out.push(coords[coords.length - 1]);
  return out;
}

/** Signed turn angle from bearing b1 to b2 in (-180, 180]; negative = left. */
export function turnAngle(b1: number, b2: number): number {
  let d = (b2 - b1) % 360;
  if (d > 180) d -= 360;
  if (d <= -180) d += 360;
  return d;
}
