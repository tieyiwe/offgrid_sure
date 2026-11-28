/**
 * The single, always-mounted map. Layout changes only move/resize its container, so the map
 * (and its camera, route and tiles) survives rotation and phone <-> tablet transitions.
 */
import { AttributionControl, Map as MLMap, type MapTouchEvent, setWorkerUrl } from 'maplibre-gl';
// MapLibre looks for its worker next to its own module, which bundlers move; let Vite bundle it.
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { useEffect, useRef } from 'react';
import { pauseFollowing } from '../nav/navigator';
import { useApp } from '../store/appStore';
import { attachMap, detachMap, resize, showPosition, showTrail } from './mapController';
import { buildStyle } from './style';

interface Props {
  tilesUrl: string;
  bbox: [number, number, number, number];
  onBearing: (deg: number) => void;
  onLongPress: (p: [number, number]) => void;
}

const LONG_PRESS_MS = 550;

setWorkerUrl(maplibreWorkerUrl);

export function MapView({ tilesUrl, bbox, onBearing, onLongPress }: Props) {
  const container = useRef<HTMLDivElement>(null);
  const setState = useApp((s) => s.set);
  const longPressRef = useRef(onLongPress);
  longPressRef.current = onLongPress;
  const bearingRef = useRef(onBearing);
  bearingRef.current = onBearing;

  useEffect(() => {
    if (!container.current) return;
    const map = new MLMap({
      container: container.current,
      style: buildStyle(tilesUrl, new URL(import.meta.env.BASE_URL, window.location.origin).href.replace(/\/$/, '')),
      bounds: bbox,
      maxBounds: [bbox[0] - 1, bbox[1] - 1, bbox[2] + 1, bbox[3] + 1],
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
  }, [tilesUrl, bbox, setState]);

  return <div ref={container} className="h-full w-full" data-testid="map" aria-label="Map" role="application" />;
}
