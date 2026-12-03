/**
 * The single, always-mounted map. Layout changes only move/resize its container, so the map
 * (and its camera, route and tiles) survives rotation and phone <-> tablet transitions.
 */
import { useTranslation } from 'react-i18next';
import { AttributionControl, Map as MLMap, type MapTouchEvent, setWorkerUrl } from 'maplibre-gl';
// MapLibre looks for its worker next to its own module, which bundlers move; let Vite bundle it.
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { useEffect, useRef } from 'react';
import { pauseFollowing } from '../nav/navigator';
import { type Region, useApp } from '../store/appStore';
import { addRegionToMap, attachMap, detachMap, removeRegionFromMap, resize, showPosition, showTrail } from './mapController';
import { buildStyle } from './style';

interface Props {
  /** States installed when the map is created; later ones are added via addRegionToMap. */
  regions: Region[];
  onBearing: (deg: number) => void;
  onLongPress: (p: [number, number]) => void;
}

const LONG_PRESS_MS = 550;

function unionBbox(regions: Region[]): [number, number, number, number] {
  const b = regions.map((r) => r.manifest.bbox);
  return [Math.min(...b.map((x) => x[0])), Math.min(...b.map((x) => x[1])), Math.max(...b.map((x) => x[2])), Math.max(...b.map((x) => x[3]))];
}

setWorkerUrl(maplibreWorkerUrl);

export function MapView({ regions, onBearing, onLongPress }: Props) {
  const { t } = useTranslation();
  const container = useRef<HTMLDivElement>(null);
  const initialRegions = useRef(regions);
  const setState = useApp((s) => s.set);
  const longPressRef = useRef(onLongPress);
  longPressRef.current = onLongPress;
  const bearingRef = useRef(onBearing);
  bearingRef.current = onBearing;

  useEffect(() => {
    if (!container.current) return;
    const map = new MLMap({
      container: container.current,
      style: buildStyle(
        initialRegions.current.map((r) => ({ id: r.manifest.id, url: r.tilesKey })),
        new URL(import.meta.env.BASE_URL, window.location.origin).href.replace(/\/$/, ''),
      ),
      bounds: unionBbox(initialRegions.current),
      attributionControl: false,
      dragRotate: true,
      touchPitch: false,
      maxZoom: 18,
      fadeDuration: 0, // cheaper on budget phones
    });
    map.touchZoomRotate.enableRotation();
    // OSM attribution must stay visible: bottom-left on split layouts; moved above the sheet on phones (index.css).
    map.addControl(new AttributionControl({ compact: true }), 'bottom-left');
    map.on('load', () => {
      attachMap(map);
      // States opened or removed after the style was built but before the map finished loading
      // (boot opens installed states one by one; addRegionToMap/removeRegionFromMap are no-ops
      // until attachMap) would otherwise never show, or never leave, until a reload.
      const pack = useApp.getState().pack;
      const now = pack.status === 'ready' ? pack.regions : [];
      for (const r of initialRegions.current) {
        if (!now.some((x) => x.manifest.id === r.manifest.id)) removeRegionFromMap(r.manifest.id);
      }
      for (const r of now) if (!initialRegions.current.includes(r)) addRegionToMap(r.manifest.id, r.tilesKey);
      showPosition(useApp.getState().position, useApp.getState().heading);
      showTrail(useApp.getState().trail.points);
      setState({ mapCenter: map.getCenter().toArray() as [number, number] });
    });
    map.on('moveend', () => setState({ mapCenter: map.getCenter().toArray() as [number, number] }));
    map.on('rotate', () => bearingRef.current(map.getBearing()));
    map.on('dragstart', pauseFollowing); // user pans during navigation -> stop following
    // Desktop/demo: right click. Touch: long-press (cancelled by any pan/zoom).
    map.on('contextmenu', (e) => longPressRef.current(e.lngLat.toArray() as [number, number]));
    let timer: ReturnType<typeof setTimeout> | undefined;
    map.on('touchstart', (e: MapTouchEvent) => {
      if (e.points.length !== 1) return;
      timer = setTimeout(() => longPressRef.current(e.lngLat.toArray() as [number, number]), LONG_PRESS_MS);
    });
    const cancel = () => clearTimeout(timer);
    map.on('touchend', cancel);
    map.on('touchcancel', cancel);
    map.on('movestart', cancel);

    const observer = new ResizeObserver(() => resize());
    observer.observe(container.current);
    return () => {
      observer.disconnect();
      detachMap();
      map.remove();
    };
  }, [setState]);

  return <div ref={container} className="h-full w-full" data-testid="map" aria-label={t('a11y.map')} role="application" />;
}
