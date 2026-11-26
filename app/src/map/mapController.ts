/**
 * Thin imperative layer over the single MapLibre instance: overlays (location dot, route,
 * destination) and camera helpers used by buttons and panels.
 */
import type * as GeoJSON from 'geojson';
import { type GeoJSONSource, LngLatBounds, type Map as MLMap } from 'maplibre-gl';
import type { LonLat } from '../routing/geo';

let map: MLMap | null = null;

const ROUTE = 'route';
const POSITION = 'position';
const DEST = 'destination';
const empty = { type: 'FeatureCollection', features: [] } as GeoJSON.FeatureCollection;

export function attachMap(m: MLMap): void {
  map = m;
  m.addSource(ROUTE, { type: 'geojson', data: empty });
  m.addSource(POSITION, { type: 'geojson', data: empty });
  m.addSource(DEST, { type: 'geojson', data: empty });
  // Route line: accent, 8 px, round caps (with a dark casing for contrast over roads).
  m.addLayer({ id: 'route-casing', type: 'line', source: ROUTE, layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': '#1A0E04', 'line-width': 12 } });
  m.addLayer({ id: 'route-line', type: 'line', source: ROUTE, layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': '#FF7A1A', 'line-width': 8 } });
  m.addLayer({ id: 'dest-halo', type: 'circle', source: DEST, paint: { 'circle-radius': 14, 'circle-color': '#FF7A1A', 'circle-opacity': 0.25 } });
  m.addLayer({ id: 'dest-dot', type: 'circle', source: DEST,
    paint: { 'circle-radius': 7, 'circle-color': '#FF7A1A', 'circle-stroke-color': '#0F1419', 'circle-stroke-width': 3 } });
  m.addLayer({ id: 'position-halo', type: 'circle', source: POSITION, paint: { 'circle-radius': 18, 'circle-color': '#4DA3FF', 'circle-opacity': 0.2 } });
  m.addLayer({ id: 'position-dot', type: 'circle', source: POSITION,
    paint: { 'circle-radius': 8, 'circle-color': '#4DA3FF', 'circle-stroke-color': '#E8EDF2', 'circle-stroke-width': 3 } });
}

export function detachMap(): void {
  map = null;
}

const setData = (id: string, data: GeoJSON.FeatureCollection | GeoJSON.Feature) =>
  (map?.getSource(id) as GeoJSONSource | undefined)?.setData(data);

const point = (p: LonLat): GeoJSON.Feature => ({ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: p } });

export function showPosition(p: LonLat | null): void {
  setData(POSITION, p ? point(p) : empty);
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

export function resize(): void {
  map?.resize();
}
