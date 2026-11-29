/**
 * Native-style Back. The app is one page, so the phone's Back button would close it. We keep
 * one "guard" entry in the browser history: each Back press closes the top-most layer
 * (SOS > navigation > tab > route > search). On the plain map, the first Back shows
 * "Press back again to exit" and a second press within 2 s leaves the app.
 */
import i18n from '../i18n';
import { endNavigation } from '../nav/navigator';
import { useApp } from '../store/appStore';
import { clearAll } from './actions';

/** Closes the top-most layer. Returns false when already at the home map. */
export function goBack(): boolean {
  const s = useApp.getState();
  if (s.sosOpen) return void s.set({ sosOpen: false }), true;
  if (s.nav) return void endNavigation(), true; // back to the route preview
  if (s.tab !== 'map') return void s.set({ tab: 'map' }), true;
  if (s.destination) return void clearAll(), true;
  if (s.query || s.results.length) return void s.set({ query: '', results: [], searchNote: null }), true;
  return false;
}

let installed = false;
let exitArmedUntil = 0;
let rearm: ReturnType<typeof setTimeout> | undefined;

export function showToast(message: string): void {
  useApp.getState().set({ toast: message });
  setTimeout(() => useApp.getState().toast === message && useApp.getState().set({ toast: null }), 2200);
}

export function installBackHandler(): void {
  if (installed) return;
  installed = true;
  const guard = () => history.pushState({ offgridsure: true }, '');
  guard();
  window.addEventListener('popstate', () => {
    if (goBack()) return guard();
    if (Date.now() < exitArmedUntil) return; // second press: no guard left, the next Back leaves
    exitArmedUntil = Date.now() + 2000;
    showToast(i18n.t('app.backToExit'));
    // No guard for 2 s: a second Back exits like a native app. Then re-arm.
    clearTimeout(rearm);
    rearm = setTimeout(guard, 2000);
  });
}
