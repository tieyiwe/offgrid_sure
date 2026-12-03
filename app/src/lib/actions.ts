/** User actions that span search, routing and the map. Components call these; state lives in the store. */
import { endNavigation, startNavigation } from '../nav/navigator';
import { flyTo, showDestination, showRoute } from '../map/mapController';
import { routing } from '../routing/routingClient';
import type { TravelMode } from '../routing/snap';
import type { RankedHit } from '../search/query';
import { search } from '../search/searchClient';
import { type Destination, useApp } from '../store/appStore';
import { addRecent } from './recents';
import { showToast } from './backNav';
import { privateLocked, unlockPrivateInfo } from './privateInfo';
import i18n from '../i18n';
import { detectRegion } from '../pack/coverage';

let searchSeq = 0;

export async function runSearch(text: string): Promise<void> {
  const { set, position, mapCenter } = useApp.getState();
  set({ query: text });
  const seq = ++searchSeq;
  if (text.trim().length < 2) {
    set({ results: [], searchNote: null });
    return;
  }
  let answer: Awaited<ReturnType<typeof search.query>>;
  try {
    answer = await search.query(text, position ?? mapCenter);
  } catch {
    // Search worker failed (e.g. database not open yet): show no results rather than an
    // unhandled rejection and a list stuck on the previous query.
    if (seq === searchSeq) set({ results: [], searchNote: null });
    return;
  }
  const { hits, corrected, close } = answer;
  if (seq !== searchSeq) return; // drop stale answers
  const outside = missingRegion(text, hits.length === 0 || Boolean(corrected || close));
  set({ results: hits, searchNote: corrected || close || outside ? { corrected, close, outside } : null });
}

/**
 * The state a search names when its map isn't on the phone. A state, its abbreviation or a ZIP
 * counts always; a big city name only when the search found nothing exact (`unsure`).
 */
function missingRegion(text: string, unsure: boolean): { id: string; name: string } | undefined {
  const found = detectRegion(text);
  if (!found || (!found.strong && !unsure)) return undefined;
  const pack = useApp.getState().pack;
  const installed = pack.status === 'ready' ? pack.regions.map((r) => r.manifest.id) : [];
  return installed.includes(found.id) ? undefined : { id: found.id, name: found.name };
}

/** Opens the maps tab with the "Add a state" list filtered to `name` (empty = whole list). */
/**
 * Opens the maps tab on a state. With `id`, its download starts right away: on mobile data the
 * "download now?" question comes first, and when a plan is needed the plans screen opens naming
 * that state, then the download starts after checkout (PacksPanel + lib/packActions).
 */
export function goGetMap(name = '', id?: string): void {
  useApp.getState().set({ tab: 'packs', searchOpen: false, sosOpen: false, prepOpen: false, packsQuery: name, autoInstall: id ?? null });
}

export function hitTitle(h: RankedHit): string {
  return h.name || h.address;
}

export function hitSubtitle(h: RankedHit): string {
  // Where it is, so same-named places (e.g. a chain store) can be told apart.
  const where = h.city || (h.locality ? i18n.t('search.near', { place: h.locality }) : '');
  const line = [h.name ? h.address : '', where].filter(Boolean).join(', ');
  if (h.details) return [h.details, where].filter(Boolean).join(' · '); // e.g. EV charging details
  return line;
}

export function chooseDestination(dest: Destination): void {
  useApp.getState().set({ destination: dest, results: [], query: dest.name, route: { status: 'idle' }, searchOpen: false });
  showRoute(null);
  showDestination(dest.point);
  flyTo(dest.point, 15);
}

/** Route to a place from anywhere in the app: show it on the map tab and compute the route. */
export function goToPlace(dest: Destination, mode?: TravelMode): void {
  // One state change (not "map home, then place") so phone Back returns to where the user came from.
  useApp.getState().set({ tab: 'map', prepOpen: false, sosOpen: false, destination: dest, results: [], query: dest.name, route: { status: 'idle' }, searchOpen: false });
  showRoute(null);
  showDestination(dest.point);
  flyTo(dest.point, 15);
  void computeRoute(mode);
}

/** "Get me home": one tap routes home and starts navigation (asks to set home first). */
export async function getMeHome(): Promise<void> {
  const { profile, set } = useApp.getState();
  if (!profile.home) {
    set({ tab: 'me' });
    return;
  }
  // Home is private info: behind the phone lock when one is set.
  if (privateLocked() && !(await unlockPrivateInfo())) {
    showToast(i18n.t('home.lockedHome'));
    return;
  }
  set({ tab: 'map' });
  chooseDestination({ name: profile.home.label, subtitle: '', point: profile.home.point, private: true });
  await computeRoute();
  if (useApp.getState().route.status === 'ready') startNavigation();
}

/** Bumped by every computeRoute call, so only the newest request may write its answer. */
let routeSeq = 0;

export async function computeRoute(mode?: TravelMode): Promise<void> {
  const state = useApp.getState();
  const travel = mode ?? state.mode;
  const from = state.position ?? state.mapCenter;
  if (!state.destination || !from) return;
  const seq = ++routeSeq;
  state.set({ mode: travel, route: { status: 'calculating' } });
  // A newer request (e.g. Drive -> Walk while the drive route was still computing) or a
  // different destination wins; a slower, older answer must not overwrite it.
  const stale = () => seq !== routeSeq || useApp.getState().destination !== state.destination;
  try {
    const result = await routing.route({ from, to: state.destination.point, mode: travel });
    if (stale()) return; // user moved on
    if (!result.ok) {
      useApp.getState().set({ route: { status: 'error', error: result.error } });
      showRoute(null);
      return;
    }
    const s = useApp.getState();
    s.set({ route: { status: 'ready', route: result }, recents: addRecent(s.recents, s.destination!) });
    showRoute(result.coordinates);
  } catch (err) {
    if (stale()) return;
    useApp.getState().set({ route: { status: 'error', error: err instanceof Error ? err.message : String(err) } });
  }
}

export function clearAll(): void {
  if (useApp.getState().nav) endNavigation();
  useApp.getState().set({ destination: null, results: [], query: '', route: { status: 'idle' }, searchOpen: false });
  showRoute(null);
  showDestination(null);
}
