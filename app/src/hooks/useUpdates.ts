/**
 * Keeps the app and the map current without the user deleting anything:
 *  - App code: the service worker downloads a new version in the background; we flag it and
 *    the user applies it with one tap (personal data and maps live outside the app code).
 *  - Maps: when online, check for newer map data (at start, on reconnect, every 6 hours).
 */
import { useEffect } from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { checkPackUpdate } from '../lib/updates';
import { useApp } from '../store/appStore';

let applyUpdate: (() => Promise<void>) | null = null;

/** Reloads into the new app version that is already downloaded. */
export const applyAppUpdate = () => void applyUpdate?.();

export function useUpdates(): void {
  const packReady = useApp((s) => s.pack.status === 'ready');
  const {
    needRefresh: [needRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_url, reg) {
      // Look for a new app version hourly while online.
      // update() rejects when the check fails (flaky network, server down): not an error worth reporting.
      if (reg) setInterval(() => navigator.onLine && void reg.update().catch(() => undefined), 60 * 60 * 1000);
    },
  });
  applyUpdate = () => updateServiceWorker(true);

  useEffect(() => useApp.getState().set({ appUpdateReady: needRefresh }), [needRefresh]);

  useEffect(() => {
    if (!packReady) return;
    const check = () => navigator.onLine && void checkPackUpdate();
    check();
    window.addEventListener('online', check);
    const timer = setInterval(check, 6 * 60 * 60 * 1000);
    return () => {
      window.removeEventListener('online', check);
      clearInterval(timer);
    };
  }, [packReady]);
}
