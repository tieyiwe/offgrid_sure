/**
 * "Install app" support. Android/desktop Chrome fire `beforeinstallprompt` once the app
 * qualifies (HTTPS, manifest, service worker); we keep the event so a button can show the
 * native install dialog later. iOS has no such event: the user adds it from the Share menu.
 */
import { useSyncExternalStore } from 'react';

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

let deferred: InstallPromptEvent | null = null;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault(); // we show our own button instead of the browser's mini-bar
  deferred = e as InstallPromptEvent;
  notify();
});
window.addEventListener('appinstalled', () => {
  deferred = null;
  notify();
});

export type InstallState = 'installed' | 'available' | 'ios' | 'manual';

function current(): InstallState {
  const standalone = window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone;
  if (standalone) return 'installed';
  if (deferred) return 'available';
  return /iPad|iPhone|iPod/.test(navigator.userAgent) ? 'ios' : 'manual';
}

export function useInstallState(): InstallState {
  return useSyncExternalStore((cb) => {
    listeners.add(cb);
    return () => listeners.delete(cb);
  }, current);
}

export async function promptInstall(): Promise<void> {
  if (!deferred) return;
  await deferred.prompt();
  await deferred.userChoice;
  deferred = null;
  notify();
}
