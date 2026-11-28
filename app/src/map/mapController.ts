/**
 * Thin imperative layer over the single MapLibre instance: overlays (location dot, route,
 * destination) and camera helpers used by buttons and panels.
 */
import type * as GeoJSON from 'geojson';
import { type GeoJSONSource, LngLatBounds, type Map as MLMap } from 'maplibre-gl';
import type { LonLat } from '../routing/geo';
import type { TravelMode } from '../routing/snap';

let map: MLMap | null = null;

const ROUTE = 'route';
const POSITION = 'position';
const DEST = 'destination';
const TRAIL = 'trail';
const empty = { type: 'FeatureCollection', features: [] } as GeoJSON.FeatureCollection;

export function attachMap(m: MLMap): void {
  map = m;
  m.addSource(ROUTE, { type: 'geojson', data: empty });
  m.addSource(POSITION, { type: 'geojson', data: empty });
  m.addSource(DEST, { type: 'geojson', data: empty });
  m.addSource(TRAIL, { type: 'geojson', data: empty });
  // Breadcrumb trail: info colour, dotted, under the route.
  m.addLayer({ id: 'trail-line', type: 'line', source: TRAIL, layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': '#4DA3FF', 'line-width': 4, 'line-dasharray': [0.1, 2] } });
  // Route line: accent, 8 px, round caps (with a dark casing for contrast over roads).
  m.addLayer({ id: 'route-casing', type: 'line', source: ROUTE, layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': '#1A0E04', 'line-width': 12 } });
  m.addLayer({ id: 'route-line', type: 'line', source: ROUTE, layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': '#FF7A1A', 'line-width': 8 } });
  m.addLayer({ id: 'dest-halo', type: 'circle', source: DEST, paint: { 'circle-radius': 14, 'circle-color': '#FF7A1A', 'circle-opacity': 0.25 } });
  m.addLayer({ id: 'dest-dot', type: 'circle', source: DEST,
    paint: { 'circle-radius': 7, 'circle-color': '#FF7A1A', 'circle-stroke-color': '#0F1419', 'circle-stroke-width': 3 } });
  m.addLayer({ id: 'position-halo', type: 'circle', source: POSITION, paint: { 'circle-radius': 18, 'circle-color': '#4DA3FF', 'circle-opacity': 0.2 } });
  // The user's position is always an arrow pointing the way they are heading (GPS course or compass).
  m.addImage('puck-arrow', puckArrow(), { pixelRatio: 2 });
  m.addLayer({ id: 'position-arrow', type: 'symbol', source: POSITION,
    layout: { 'icon-image': 'puck-arrow', 'icon-rotate': ['get', 'heading'], 'icon-rotation-alignment': 'map',
      'icon-allow-overlap': true, 'icon-ignore-placement': true } });
}

/** 64x64 (32 pt) navigation arrow in the info colour with a light outline. */
function puckArrow(): ImageData {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  g.beginPath();
  g.moveTo(32, 6);
  g.lineTo(54, 56);
  g.lineTo(32, 44);
  g.lineTo(10, 56);
  g.closePath();
  g.fillStyle = '#4DA3FF';
  g.strokeStyle = '#E8EDF2';
  g.lineWidth = 5;
  g.lineJoin = 'round';
  g.stroke();
  g.fill();
  return g.getImageData(0, 0, 64, 64);
}

export function detachMap(): void {
  map = null;
}

const setData = (id: string, data: GeoJSON.FeatureCollection | GeoJSON.Feature) =>
  (map?.getSource(id) as GeoJSONSource | undefined)?.setData(data);

const point = (p: LonLat): GeoJSON.Feature => ({ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: p } });

export function showPosition(p: LonLat | null, heading: number | null = null): void {
  if (!p) return void setData(POSITION, empty);
  const f = point(p);
  f.properties = { heading: heading ?? 0 };
  setData(POSITION, f);
}

export function showTrail(points: LonLat[]): void {
  setData(TRAIL, points.length > 1 ? { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: points } } : empty);
}

export function showDestination(p: LonLat | null): void {
  setData(DEST, p ? point(p) : empty);
}

export function showRoute(coords: LonLat[] | null, fit = true): void {
  setData(ROUTE, coords ? { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: coords } } : empty);
  if (coords && fit && map) {
    const b = new LngLatBounds(coords[0], coords[0]);
    for (const c of coords) b.extend(c);
    map.fitBounds(b, { padding: fitPadding(), duration: 600, maxZoom: 16 });
  }
}

/** Padding that keeps a route clear of the panel/sheet in each layout. */
function fitPadding() {
  const phone = window.innerWidth < 600;
  return phone ? { top: 140, bottom: Math.round(window.innerHeight * 0.45), left: 40, right: 72 } : { top: 80, bottom: 80, left: 60, right: 80 };
}

export function flyTo(p: LonLat, zoom = 15): void {
  map?.flyTo({ center: p, zoom: Math.max(zoom, map.getZoom()), duration: 700 });
}

export function resetNorth(): void {
  map?.easeTo({ bearing: 0, pitch: 0, duration: 400 });
}

/** Navigation camera: street level, heading-up, the user placed low on screen to show the road ahead. */
export function followCamera(p: LonLat, heading: number, mode: TravelMode): void {
  if (!map) return;
  const phone = window.innerWidth < 600;
  const h = map.getContainer().clientHeight;
  map.easeTo({
    center: p,
    bearing: heading,
    zoom: mode === 'walk' ? 18 : 17,
    pitch: 45,
    duration: 900,
    easing: (x) => x,
    padding: { top: Math.round(h * (phone ? 0.42 : 0.35)), bottom: phone ? 220 : 40, left: 0, right: 0 },
  });
}

export function resetCamera(): void {
  map?.easeTo({ pitch: 0, bearing: 0, padding: { top: 0, bottom: 0, left: 0, right: 0 }, duration: 500 });
}

export function resize(): void {
  map?.resize();
}
