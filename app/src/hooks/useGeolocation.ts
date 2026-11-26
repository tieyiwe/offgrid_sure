/**
 * Watches the device position (works offline: GPS needs no network). Writes into the store.
 * Phase 2 adds battery-saver polling and the Capacitor plugin on native.
 */
import { useEffect } from 'react';
import { useApp } from '../store/appStore';

export function useGeolocation(): void {
  const set = useApp((s) => s.set);
  useEffect(() => {
    if (!('geolocation' in navigator)) {
      set({ positionError: 'unavailable' });
      return;
    }
    const id = navigator.geolocation.watchPosition(
      (p) => set({ position: [p.coords.longitude, p.coords.latitude], positionError: null }),
      (err) => set({ positionError: err.code === err.PERMISSION_DENIED ? 'denied' : 'unavailable' }),
      { enableHighAccuracy: true, maximumAge: 10_000, timeout: 30_000 },
    );
    return () => navigator.geolocation.clearWatch(id);
  }, [set]);
}
