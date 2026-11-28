/**
 * Device compass, so the location arrow points the way the phone faces when standing still
 * (GPS only gives a heading while moving). Android Chrome: `deviceorientationabsolute`.
 * iOS needs permission from a tap: call `enableCompass()` from a button handler.
 */
import { useEffect } from 'react';
import { showPosition } from '../map/mapController';
import { useApp } from '../store/appStore';

let compassHeading: number | null = null;

/** Latest compass heading in degrees (0 = north), or null if the device has none. */
export const getCompassHeading = () => compassHeading;

function onOrientation(e: DeviceOrientationEvent & { webkitCompassHeading?: number }): void {
  if (typeof e.webkitCompassHeading === 'number') compassHeading = e.webkitCompassHeading;
  else if (e.absolute && e.alpha !== null) compassHeading = (360 - e.alpha) % 360;
  else return;
  const { position, heading } = useApp.getState();
  // Only steer the arrow by compass when GPS gives no course (standing still).
  if (position && heading === null) showPosition(position, compassHeading);
}

export async function enableCompass(): Promise<void> {
  const D = DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<string> };
  if (typeof D.requestPermission === 'function') {
    try {
      if ((await D.requestPermission()) === 'granted') window.addEventListener('deviceorientation', onOrientation);
    } catch {
      /* user declined: arrow keeps the last known heading */
    }
  }
}

export function useCompass(): void {
  useEffect(() => {
    if (!('DeviceOrientationEvent' in window)) return;
    window.addEventListener('deviceorientationabsolute', onOrientation as EventListener);
    return () => window.removeEventListener('deviceorientationabsolute', onOrientation as EventListener);
  }, []);
}
