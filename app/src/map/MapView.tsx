/**
 * The single, always-mounted map. Layout changes only move/resize its container, so the map
 * (and its camera, route and tiles) survives rotation and phone <-> tablet transitions.
 */
import { Map as MLMap, type MapTouchEvent } from 'maplibre-gl';
import { useEffect, useRef } from 'react';
import { useApp } from '../store/appStore';
import { attachMap, detachMap, resize, showPosition } from './mapController';
import { buildStyle } from './style';

interface Props {
  tilesUrl: string;
  bbox: [number, number, number, number];
  onBearing: (deg: number) => void;
  onLongPress: (p: [number, number]) => void;
}

const LONG_PRESS_MS = 550;

export function MapView({ tilesUrl, bbox, onBearing, onLongPress }: Props) {
  const container = useRef<HTMLDivElement>(null);
  const position = useApp((s) => s.position);
  const setState = useApp((s) => s.set);
  const longPressRef = useRef(onLongPress);
  longPressRef.current = onLongPress;
  const bearingRef = useRef(onBearing);
  bearingRef.current = onBearing;

  useEffect(() => {
    if (!container.current) return;
    const map = new MLMap({
      container: container.current,
      style: buildStyle(tilesUrl, window.location.origin),
      bounds: bbox,
      maxBounds: [bbox[0] - 1, bbox[1] - 1, bbox[2] + 1, bbox[3] + 1],
      attributionControl: { compact: true },
      dragRotate: true,
      touchPitch: false,
      maxZoom: 18,
      fadeDuration: 0, // cheaper on budget phones
    });
    map.touchZoomRotate.enableRotation();
    map.on('load', () => {
      attachMap(map);
      showPosition(useApp.getState().position);
      setState({ mapCenter: map.getCenter().toArray() as [number, number] });
    });
    map.on('moveend', () => setState({ mapCenter: map.getCenter().toArray() as [number, number] }));
    map.on('rotate', () => bearingRef.current(map.getBearing()));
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

  useEffect(() => showPosition(position), [position]);

  return <div ref={container} className="absolute inset-0" data-testid="map" aria-label="Map" role="application" />;
}
