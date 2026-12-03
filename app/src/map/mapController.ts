/**
 * Thin imperative layer over the single MapLibre instance: overlays (location dot, route,
 * destination) and camera helpers used by buttons and panels.
 */
import type * as GeoJSON from 'geojson';
import { type GeoJSONSource, LngLatBounds, type Map as MLMap } from 'maplibre-gl';
import type { LonLat } from '../routing/geo';
import type { TravelMode } from '../routing/snap';
import type { HelpCategory, MapPlace } from '../search/search.worker';
import { PLACE_STYLE, placeIconImage } from './placeIcons';
import { regionLayers, regionSource, regionSourceId } from './style';

let map: MLMap | null = null;

const ROUTE = 'route';
const POSITION = 'position';
const DEST = 'destination';
const TRAIL = 'trail';
const PLACES = 'places';
/** Kept so places loaded before the map is ready still appear. */
let placesData: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };
let onPlaceTap: ((p: { name: string; category: HelpCategory; details: string; point: LonLat }) => void) | null = null;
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
  // Help places (hospitals, shelters, water, fuel, EV charging, ...): category marker + name.
  m.addSource(PLACES, { type: 'geojson', data: placesData });
  for (const cat of Object.keys(PLACE_STYLE) as HelpCategory[]) m.addImage(`place-${cat}`, placeIconImage(cat), { pixelRatio: 2 });
  m.addLayer({
    id: 'places', type: 'symbol', source: PLACES, minzoom: 11,
    layout: {
      'icon-image': ['concat', 'place-', ['get', 'category']],
      'icon-size': ['interpolate', ['linear'], ['zoom'], 11, 0.6, 15, 1],
      'symbol-sort-key': ['get', 'priority'],
      'text-field': ['step', ['zoom'], '', 13, ['get', 'name']],
      'text-font': ['Inter Regular'],
      'text-size': 11,
      'text-offset': [0, 1.6],
      'text-anchor': 'top',
      'text-optional': true,
      'text-max-width': 9,
    },
    paint: { 'text-color': '#E8EDF2', 'text-halo-color': '#0F1419', 'text-halo-width': 1.6 },
  });
  m.on('click', 'places', (e) => {
    const f = e.features?.[0];
    if (!f || !onPlaceTap) return;
    const p = f.properties as { name: string; category: HelpCategory; details: string };
    onPlaceTap({ ...p, point: (f.geometry as GeoJSON.Point).coordinates as LonLat });
  });
  m.on('mouseenter', 'places', () => (m.getCanvas().style.cursor = 'pointer'));
  m.on('mouseleave', 'places', () => (m.getCanvas().style.cursor = ''));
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

/** Order on the map when markers collide: most critical first. */
const PRIORITY: Record<HelpCategory, number> = { hospital: 0, fire: 1, police: 2, shelter: 3, clinic: 4, pharmacy: 5, water: 6, charging: 7, fuel: 8 };

export function showPlaces(places: MapPlace[], onTap: typeof onPlaceTap): void {
  onPlaceTap = onTap;
  placesData = {
    type: 'FeatureCollection',
    features: places.map((p) => ({
      type: 'Feature', id: p.id,
      properties: { name: p.name, category: p.category, details: p.details, priority: PRIORITY[p.category] },
      geometry: { type: 'Point', coordinates: [p.lon, p.lat] },
    })),
  };
  setData(PLACES, placesData);
}

/** Adds (or replaces) a state's tiles on the live map, under our overlays (trail, route, places). */
export function addRegionToMap(id: string, url: string): void {
  if (!map) return; // not created yet: MapView builds the style with the installed regions
  removeRegionFromMap(id);
  map.addSource(regionSourceId(id), regionSource(url));
  for (const layer of regionLayers(id)) map.addLayer(layer, 'trail-line');
}

export function removeRegionFromMap(id: string): void {
  if (!map?.getSource(regionSourceId(id))) return;
  for (const layer of regionLayers(id)) if (map.getLayer(layer.id)) map.removeLayer(layer.id);
  map.removeSource(regionSourceId(id));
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

/**
 * Shows a whole state: used by the map switcher. Any camera move still running (a fling, an
 * earlier switch) is stopped first so it can't carry the map back. MapLibre silently ignores a
 * fit whose padding doesn't leave room on screen (short screens, rotated phones, the browser's
 * own bars), so the padding shrinks until it fits, and as a last resort the map simply centres
 * on the state.
 */
export function fitRegion(bbox: [number, number, number, number]): void {
  if (!map) return;
  map.stop();
  const bounds: [[number, number], [number, number]] = [[bbox[0], bbox[1]], [bbox[2], bbox[3]]];
  const full = fitPadding();
  for (const scale of [1, 0.5, 0]) {
    const padding = { top: full.top * scale, bottom: full.bottom * scale, left: full.left * scale, right: full.right * scale };
    // Padding is relative to the camera's own padding (navigation sets one); reset it with the move.
    const cam = map.cameraForBounds(bounds, { padding });
    if (cam) {
      map.easeTo({ ...cam, bearing: 0, pitch: 0, padding: { top: 0, bottom: 0, left: 0, right: 0 }, duration: 800 });
      return;
    }
  }
  map.easeTo({ center: [(bbox[0] + bbox[2]) / 2, (bbox[1] + bbox[3]) / 2], zoom: 6, bearing: 0, pitch: 0, duration: 800 });
}

export function flyTo(p: LonLat, zoom = 15): void {
  map?.flyTo({ center: p, zoom: Math.max(zoom, map.getZoom()), duration: 700 });
}

export function resetNorth(): void {
  map?.easeTo({ bearing: 0, pitch: 0, duration: 400 });
}

/**
 * Enters the navigation view once (street level, tilted, user low on screen to show the road
 * ahead). After that the camera only moves with the arrow (moveCamera), every frame.
 */
/** True while the camera eases into the navigation view (per-frame moves wait for it). */
let entering = false;

export function followCamera(p: LonLat, heading: number, mode: TravelMode): void {
  if (!map) return;
  entering = true;
  map.once('moveend', () => (entering = false));
  const phone = window.innerWidth < 600;
  const h = map.getContainer().clientHeight;
  map.easeTo({
    center: p,
    bearing: heading,
    zoom: mode === 'walk' ? 18 : 17,
    pitch: 45,
    duration: 600,
    padding: { top: Math.round(h * (phone ? 0.42 : 0.35)), bottom: phone ? 220 : 40, left: 0, right: 0 },
  });
}

/** Per-frame camera update while following: no animation of its own, so it stays locked to the arrow. */
export function moveCamera(p: LonLat, heading: number): void {
  if (!map || entering) return; // let the entry transition finish first
  map.jumpTo({ center: p, bearing: heading });
}

export function resetCamera(): void {
  map?.easeTo({ pitch: 0, bearing: 0, padding: { top: 0, bottom: 0, left: 0, right: 0 }, duration: 500 });
}

export function resize(): void {
  map?.resize();
}
