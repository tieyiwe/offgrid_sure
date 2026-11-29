/**
 * Keeps the screen on like a GPS app. Browsers drop a screen wake lock whenever the app is
 * hidden (screen off, app switch), so it is re-taken every time the app becomes visible again,
 * and on the next tap if a browser insisted on a user gesture. Browsers without the Screen
 * Wake Lock API (older iPhones) use NoSleep's silent looping video, which needs a tap to start.
 */
import NoSleep from 'nosleep.js';

let wanted = false;
let sentinel: WakeLockSentinel | null = null;
let fallback: NoSleep | null = null;
let installed = false;

const hasNative = () => 'wakeLock' in navigator;

async function acquire(): Promise<void> {
  if (!wanted || document.hidden || sentinel) return;
  if (hasNative()) {
    try {
      sentinel = await navigator.wakeLock.request('screen');
      sentinel.addEventListener('release', () => {
        sentinel = null;
        void acquire(); // e.g. released by the system while still visible
      });
      return;
    } catch {
      /* not allowed right now (no user gesture yet, low battery mode): retry on next tap */
    }
  }
  try {
    fallback ??= new NoSleep();
    if (!fallback.isEnabled) await fallback.enable(); // only works inside a tap
  } catch {
    /* will retry on the next tap */
  }
}

async function release(): Promise<void> {
  const s = sentinel;
  sentinel = null;
  await s?.release().catch(() => undefined);
  if (fallback?.isEnabled) fallback.disable();
}

/** Turns "keep the screen on" on or off. Safe to call repeatedly. */
export function setKeepAwake(on: boolean): void {
  if (!installed) {
    installed = true;
    document.addEventListener('visibilitychange', () => void (document.hidden ? (sentinel = null) : acquire()));
    // Some browsers only grant the lock (or start the fallback video) during a user gesture.
    window.addEventListener('pointerdown', () => void acquire(), { capture: true });
  }
  wanted = on;
  void (on ? acquire() : release());
}
