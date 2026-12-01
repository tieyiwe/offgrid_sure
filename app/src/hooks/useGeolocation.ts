/**
 * Watches the device position (GPS needs no network) and feeds every fix to the navigator,
 * which updates the dot and, while navigating, progress and camera.
 * Emergency Prep battery saver: outside navigation, GPS runs at lower power (network/coarse
 * fixes, accepted up to 30 s old). Navigation always gets full accuracy.
 */
import { useEffect } from 'react';
import { onFix } from '../nav/navigator';
import { useApp } from '../store/appStore';

/** Fix handler shared by the watch and manual retries. */
function onPosition(p: GeolocationPosition): void {
  useApp.getState().set({ positionError: null });
  // Heading is only meaningful while moving (> ~4 km/h).
  const moving = (p.coords.speed ?? 0) > 1.1 && p.coords.heading !== null && !Number.isNaN(p.coords.heading);
  onFix([p.coords.longitude, p.coords.latitude], moving ? p.coords.heading : null);
}

function onError(err: GeolocationPositionError): void {
  useApp.getState().set({ positionError: err.code === err.PERMISSION_DENIED ? 'denied' : 'unavailable' });
}

/** Asks for a fix again (after the user turns Location on); may show the permission prompt. */
export function retryLocation(): void {
  navigator.geolocation?.getCurrentPosition(onPosition, onError, { enableHighAccuracy: true, timeout: 20_000, maximumAge: 0 });
}

export function useGeolocation(): void {
  const set = useApp((s) => s.set);
  const lowPower = useApp((s) => s.prep.active && s.prep.batterySaver && s.nav === null);
  useEffect(() => {
    if (!('geolocation' in navigator)) {
      set({ positionError: 'unavailable' });
      return;
    }
    const id = navigator.geolocation.watchPosition(onPosition, onError,
      lowPower
        ? { enableHighAccuracy: false, maximumAge: 30_000, timeout: 60_000 }
        : { enableHighAccuracy: true, maximumAge: 2_000, timeout: 30_000 },
    );
    return () => navigator.geolocation.clearWatch(id);
  }, [set, lowPower]);
}
