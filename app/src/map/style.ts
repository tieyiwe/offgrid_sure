/**
 * Dark MapLibre style for the OpenMapTiles schema produced by Planetiler, using the SPEC
 * section 7 map colours. Glyphs are bundled with the app, so the style needs no network.
 */
import type { LayerSpecification, StyleSpecification, VectorSourceSpecification } from 'maplibre-gl';

export const MAP_COLORS = {
  land: '#17202A',
  building: '#1C2733',
  park: '#16352E',
  water: '#0E2A3F',
  waterLine: '#1D4466',
  roadMinor: '#26323E',
  roadMajor: '#2C3A48',
  roadHighway: '#3A4B5C',
  label: '#C9D2DB',
  labelMuted: '#9AA6B2',
  halo: '#0F1419',
  boundary: '#4A5A6A',
} as const;

const REGULAR = ['Inter Regular'];
const BOLD = ['Inter Bold'];

const ATTRIBUTION = '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>';

export const regionSourceId = (regionId: string) => `osm-${regionId}`;

/** The vector source for one state pack. */
export const regionSource = (url: string): VectorSourceSpecification => ({ type: 'vector', url, attribution: ATTRIBUTION });

/** Map layers for one state pack (each installed state gets its own copy, drawn from its own source). */
export function regionLayers(regionId: string): LayerSpecification[] {
  const src = regionSourceId(regionId);
  return baseLayers().map((l) => ({ ...l, id: `${String(l.id)}-${regionId}`, source: src }) as unknown as LayerSpecification);
}

export function buildStyle(regions: { id: string; url: string }[], glyphBase: string): StyleSpecification {
  return {
    version: 8,
    glyphs: `${glyphBase}/glyphs/{fontstack}/{range}.pbf`,
    sources: Object.fromEntries(regions.map((r) => [regionSourceId(r.id), regionSource(r.url)])),
    layers: [
      { id: 'background', type: 'background', paint: { 'background-color': MAP_COLORS.land } },
      ...regions.flatMap((r) => regionLayers(r.id)),
    ],
  };
}

/** Layer definitions shared by every region (the `source` is filled in per region). */
function baseLayers(): Record<string, unknown>[] {
  const minor = ['minor', 'service', 'track'];
  return [
      {
        id: 'landcover-green', type: 'fill', 'source-layer': 'landcover',
        filter: ['in', ['get', 'class'], ['literal', ['wood', 'grass', 'wetland', 'scrub']]],
        paint: { 'fill-color': MAP_COLORS.park, 'fill-opacity': 0.55 },
      },
      {
        id: 'park', type: 'fill', 'source-layer': 'park',
        paint: { 'fill-color': MAP_COLORS.park, 'fill-opacity': 0.8 },
      },
      {
        id: 'landuse-hospital', type: 'fill', 'source-layer': 'landuse',
        filter: ['==', ['get', 'class'], 'hospital'],
        paint: { 'fill-color': '#3A1416', 'fill-opacity': 0.6 },
      },
      { id: 'water', type: 'fill', 'source-layer': 'water', paint: { 'fill-color': MAP_COLORS.water } },
      {
        id: 'waterway', type: 'line', 'source-layer': 'waterway', minzoom: 9,
        paint: { 'line-color': MAP_COLORS.waterLine, 'line-width': ['interpolate', ['linear'], ['zoom'], 9, 0.5, 15, 2] },
      },
      {
        id: 'building', type: 'fill', 'source-layer': 'building', minzoom: 13,
        paint: { 'fill-color': MAP_COLORS.building, 'fill-outline-color': '#223040' },
      },
      {
        id: 'boundary-state', type: 'line', 'source-layer': 'boundary',
        filter: ['<=', ['get', 'admin_level'], 4],
        paint: { 'line-color': MAP_COLORS.boundary, 'line-width': 1, 'line-dasharray': [3, 2] },
      },
      {
        id: 'road-path', type: 'line', 'source-layer': 'transportation', minzoom: 14,
        filter: ['==', ['get', 'class'], 'path'],
        paint: { 'line-color': MAP_COLORS.roadMinor, 'line-width': 1, 'line-dasharray': [2, 1.5] },
      },
      {
        id: 'road-minor', type: 'line', 'source-layer': 'transportation', minzoom: 12,
        filter: ['in', ['get', 'class'], ['literal', minor]],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': MAP_COLORS.roadMinor, 'line-width': ['interpolate', ['exponential', 1.5], ['zoom'], 12, 0.8, 18, 10] },
      },
      {
        id: 'road-major', type: 'line', 'source-layer': 'transportation',
        filter: ['in', ['get', 'class'], ['literal', ['secondary', 'tertiary']]],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': MAP_COLORS.roadMajor, 'line-width': ['interpolate', ['exponential', 1.5], ['zoom'], 8, 0.6, 18, 16] },
      },
      {
        id: 'road-primary', type: 'line', 'source-layer': 'transportation',
        filter: ['in', ['get', 'class'], ['literal', ['primary', 'trunk']]],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#334455', 'line-width': ['interpolate', ['exponential', 1.5], ['zoom'], 6, 0.6, 18, 20] },
      },
      {
        id: 'road-motorway', type: 'line', 'source-layer': 'transportation',
        filter: ['==', ['get', 'class'], 'motorway'],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': MAP_COLORS.roadHighway, 'line-width': ['interpolate', ['exponential', 1.5], ['zoom'], 5, 0.8, 18, 22] },
      },
      {
        id: 'road-label', type: 'symbol', 'source-layer': 'transportation_name', minzoom: 13,
        layout: {
          'symbol-placement': 'line', 'text-field': ['get', 'name'], 'text-font': REGULAR,
          'text-size': ['interpolate', ['linear'], ['zoom'], 13, 11, 18, 14],
        },
        paint: { 'text-color': MAP_COLORS.labelMuted, 'text-halo-color': MAP_COLORS.halo, 'text-halo-width': 1.5 },
      },
      {
        id: 'water-label', type: 'symbol', 'source-layer': 'water_name',
        layout: { 'text-field': ['get', 'name'], 'text-font': REGULAR, 'text-size': 12 },
        paint: { 'text-color': '#6F95B8', 'text-halo-color': MAP_COLORS.halo, 'text-halo-width': 1.2 },
      },
      {
        id: 'place-minor', type: 'symbol', 'source-layer': 'place', minzoom: 11,
        filter: ['in', ['get', 'class'], ['literal', ['village', 'hamlet', 'suburb', 'neighbourhood']]],
        layout: { 'text-field': ['get', 'name'], 'text-font': REGULAR, 'text-size': 12 },
        paint: { 'text-color': MAP_COLORS.label, 'text-halo-color': MAP_COLORS.halo, 'text-halo-width': 1.5 },
      },
      {
        id: 'place-major', type: 'symbol', 'source-layer': 'place',
        filter: ['in', ['get', 'class'], ['literal', ['city', 'town']]],
        layout: {
          'text-field': ['get', 'name'], 'text-font': BOLD,
          'text-size': ['interpolate', ['linear'], ['zoom'], 6, 11, 12, 16],
        },
        paint: { 'text-color': MAP_COLORS.label, 'text-halo-color': MAP_COLORS.halo, 'text-halo-width': 1.8 },
      },
  ];
}
