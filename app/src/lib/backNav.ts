/**
 * Native-style Back with real screen history. Every time the user moves to another screen
 * (tab, SOS, search results, a place, navigation), the screen they left is remembered.
 * Back (phone button or the on-screen arrow) returns to exactly that screen.
 * The home map is the root: arriving there clears the history, and Back on it shows
 * "Press back again to exit"; a second press within 2 s leaves the app.
 *
 * The app is a single page, so we keep one "guard" entry in the browser history to receive
 * the phone's Back press instead of letting it close the app.
 */
import i18n from '../i18n';
import { showDestination, showRoute } from '../map/mapController';
import { endNavigation } from '../nav/navigator';
import { type Destination, type RouteState, type Tab, useApp } from '../store/appStore';
import type { RankedHit } from '../search/query';

type AppState = ReturnType<typeof useApp.getState>;

/** What is needed to put a screen back exactly as it was. */
interface Snapshot {
  tab: Tab;
  sosOpen: boolean;
  prepOpen: boolean;
  plansOpen: boolean;
  supportOpen: boolean;
  quickStartOpen: boolean;
  destination: Destination | null;
  route: RouteState;
  query: string;
  results: RankedHit[];
  searchNote: AppState['searchNote'];
  searchOpen: boolean;
  navigating: boolean;
}

const MAX_HISTORY = 30;
const history_: Snapshot[] = [];
let restoring = false;

/** Identifies the screen the user is looking at; a change of key = navigation. */
function screenKey(s: AppState): string {
  if (s.sosOpen) return 'sos';
  if (s.supportOpen) return 'support';
  if (s.quickStartOpen) return 'quickstart';
  if (s.plansOpen) return 'plans';
  if (s.prepOpen) return 'prep';
  if (s.searchOpen) return 'searching';
  if (s.tab !== 'map') return `tab:${s.tab}`;
  if (s.nav) return 'nav';
  if (s.destination) return `place:${s.destination.point.join(',')}`;
  if (s.query.trim().length >= 2) return 'search';
  return 'home';
}

const snapshot = (s: AppState): Snapshot => ({
  tab: s.tab, sosOpen: s.sosOpen, prepOpen: s.prepOpen, plansOpen: s.plansOpen, supportOpen: s.supportOpen, quickStartOpen: s.quickStartOpen, destination: s.destination, route: s.route,
  query: s.query, results: s.results, searchNote: s.searchNote, searchOpen: s.searchOpen, navigating: s.nav !== null,
});

function restore(snap: Snapshot): void {
  restoring = true;
  try {
    const s = useApp.getState();
    if (s.nav && !snap.navigating) endNavigation(); // leaving navigation -> its route preview
    // A route saved while still "calculating" is out of date: that calculation has finished (or is
    // still running and will update the live state). Restoring it would leave "Calculating…" forever.
    const sameDest = snap.destination?.point.join() === s.destination?.point.join();
    const route = snap.route.status === 'calculating' ? (sameDest ? s.route : { status: 'idle' as const }) : snap.route;
    s.set({
      tab: snap.tab, sosOpen: snap.sosOpen, prepOpen: snap.prepOpen, plansOpen: snap.plansOpen, supportOpen: snap.supportOpen, quickStartOpen: snap.quickStartOpen, destination: snap.destination, route,
      query: snap.query, results: snap.results, searchNote: snap.searchNote, searchOpen: snap.searchOpen,
    });
    // Going back never leaves the keyboard covering the screen (e.g. back into the results list).
    (document.activeElement as HTMLElement | null)?.blur?.();
    // Keep the map overlays in step with the restored screen.
    showDestination(snap.destination?.point ?? null);
    showRoute(route.status === 'ready' ? route.route.coordinates : null, false);
  } finally {
    restoring = false;
  }
}

/** Goes to the previous screen. Returns false when already on the home map. */
export function goBack(): boolean {
  const prev = history_.pop();
  if (prev) {
    restore(prev);
    return true;
  }
  const s = useApp.getState();
  if (screenKey(s) === 'home') return false;
  // No recorded history (e.g. just after start-up): fall back to the home map.
  restore({ tab: 'map', sosOpen: false, prepOpen: false, plansOpen: false, supportOpen: false, quickStartOpen: false, destination: null, route: { status: 'idle' }, query: '', results: [], searchNote: null, searchOpen: false, navigating: false });
  return true;
}

export function showToast(message: string): void {
  useApp.getState().set({ toast: message });
  setTimeout(() => useApp.getState().toast === message && useApp.getState().set({ toast: null }), 2200);
}

let installed = false;
let exitArmedUntil = 0;
let rearm: ReturnType<typeof setTimeout> | undefined;

export function installBackHandler(): void {
  if (installed) return;
  installed = true;

  // Record the screen the user leaves whenever they move to another one.
  useApp.subscribe((state, prev) => {
    if (restoring) return;
    const from = screenKey(prev);
    const to = screenKey(state);
    if (from === to) return;
    if (to === 'home') history_.length = 0; // home is the root
    else {
      history_.push(snapshot(prev));
      if (history_.length > MAX_HISTORY) history_.shift();
    }
  });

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
