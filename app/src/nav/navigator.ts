/**
 * Turn-by-turn navigation controller. Every GPS fix (real or simulated) goes through onFix():
 * it updates the location dot, tracks progress along the route, moves the camera, speaks
 * upcoming turns, reroutes when the user leaves the route, and detects arrival.
 * Everything runs on-device; rerouting uses the same offline router.
 */
import { getCompassHeading } from '../hooks/useCompass';
import i18n from '../i18n';
import { addRecent } from '../lib/recents';
import { formatDistance } from '../lib/format';
import { stepText } from '../lib/stepText';
import { addTrailPoint, saveTrail } from '../lib/trail';
import { followCamera, resetCamera, showRoute, showTrail } from '../map/mapController';
import { animatePuck } from './puck';
import type { LonLat } from '../routing/geo';
import { routing } from '../routing/routingClient';
import { type NavState, useApp } from '../store/appStore';
import { indexRoute, locate, type RouteIndex } from './progress';
import { startSimulation, stopSimulation } from './simulator';
import { speak, stopSpeaking } from './voice';

/** Distances (m) by mode: leaving the route, arriving, and the two voice prompts per turn. */
const TUNING = {
  drive: { offRoute: 45, arrive: 30, farPrompt: 400, nearPrompt: 60, simSpeed: 14 },
  walk: { offRoute: 30, arrive: 15, farPrompt: 60, nearPrompt: 15, simSpeed: 2 },
} as const;

let index: RouteIndex | null = null;
/** Whether the camera has made its one transition into the navigation view. */
let enteredFollowView = false;
/** Last direction of travel, so the arrow keeps pointing sensibly when the car stops. */
let lastHeading = 0;
let spoken = new Set<string>();
let offRouteFixes = 0;
let wakeLock: WakeLockSentinel | null = null;
let reroutedTimer: ReturnType<typeof setTimeout> | undefined;

const t = (key: string, opts: Record<string, unknown> = {}) => i18n.t(key, opts);

function patchNav(patch: Partial<NavState>): void {
  const nav = useApp.getState().nav;
  if (nav) useApp.getState().set({ nav: { ...nav, ...patch } });
}

/** Keep the screen on while navigating (best effort; not every browser supports it). */
async function keepAwake(on: boolean): Promise<void> {
  try {
    if (on && !wakeLock && 'wakeLock' in navigator) wakeLock = await navigator.wakeLock.request('screen');
    if (!on && wakeLock) {
      await wakeLock.release();
      wakeLock = null;
    }
  } catch {
    wakeLock = null;
  }
}

function say(text: string): void {
  if (!useApp.getState().nav?.muted) speak(text);
}

/** Entry point for every position fix. `source` lets the simulator take over from real GPS. */
export function onFix(p: LonLat, heading: number | null, source: 'gps' | 'sim' = 'gps'): void {
  const state = useApp.getState();
  if (source === 'gps' && state.nav?.simulating) return;
  const trail = addTrailPoint(state.trail, p);
  if (trail !== state.trail) {
    saveTrail(trail);
    showTrail(trail.points);
  }
  state.set({ position: p, heading, trail });
  if (heading !== null) lastHeading = heading;

  const nav = state.nav;
  if (!nav || nav.status !== 'active' || !index || state.route.status !== 'ready') {
    animatePuck(p, heading ?? getCompassHeading() ?? lastHeading, () => false);
    return;
  }
  const tune = TUNING[state.mode];
  const progress = locate(index, p, nav.progress?.along ?? 0);

  if (progress.offRoute > tune.offRoute) {
    offRouteFixes++;
    if (offRouteFixes >= 2 && !nav.rerouting) void reroute(p);
  } else {
    offRouteFixes = 0;
  }

  if (progress.remaining <= tune.arrive) {
    patchNav({ status: 'arrived', progress });
    say(t('nav.arrived'));
    void keepAwake(false);
    stopSimulation();
    return;
  }
  patchNav({ progress });
  announce(progress.nextStep, progress.toNext);
  // On the route: draw the arrow ON the route line, pointing along the road (GPS is often a few
  // metres off to the side). Off the route: show the true position.
  const onRoute = progress.offRoute <= tune.offRoute;
  const shownAt = onRoute ? progress.snapped : p;
  const shownHeading = onRoute ? progress.routeBearing : (heading ?? lastHeading);
  if (nav.following && !enteredFollowView) {
    followCamera(shownAt, shownHeading, state.mode); // one transition into the navigation view
    enteredFollowView = true;
  }
  animatePuck(shownAt, shownHeading, () => useApp.getState().nav?.following === true);
}

/** Two prompts per maneuver: "In 0.2 mi, turn left onto X", then "Turn left onto X". */
function announce(stepIndex: number, toNext: number): void {
  const { route, mode } = useApp.getState();
  if (route.status !== 'ready') return;
  const step = route.route.steps[stepIndex];
  if (!step || step.maneuver === 'arrive') return;
  const tune = TUNING[mode];
  const text = stepText(step, i18n.t);
  if (toNext <= tune.nearPrompt && !spoken.has(`${stepIndex}n`)) {
    spoken.add(`${stepIndex}n`).add(`${stepIndex}f`);
    say(text);
  } else if (toNext <= tune.farPrompt && toNext > tune.nearPrompt + 20 && !spoken.has(`${stepIndex}f`)) {
    spoken.add(`${stepIndex}f`);
    say(t('nav.inDistance', { distance: formatDistance(toNext, i18n.t, i18n.language), instruction: text }));
  }
}

async function reroute(from: LonLat): Promise<void> {
  const { destination, mode } = useApp.getState();
  if (!destination) return;
  patchNav({ rerouting: true });
  try {
    const result = await routing.route({ from, to: destination.point, mode });
    if (!useApp.getState().nav) return; // navigation ended meanwhile
    if (result.ok) {
      useApp.getState().set({ route: { status: 'ready', route: result } });
      index = indexRoute(result.coordinates, result.steps);
      spoken = new Set();
      offRouteFixes = 0;
      showRoute(result.coordinates, false);
      patchNav({ rerouting: false, rerouted: true, progress: null });
      say(t('nav.rerouted'));
      clearTimeout(reroutedTimer);
      reroutedTimer = setTimeout(() => patchNav({ rerouted: false }), 4000);
    } else {
      patchNav({ rerouting: false }); // try again on the next fixes
    }
  } catch {
    patchNav({ rerouting: false });
  }
}

/** "Start": switch from route preview to live turn-by-turn. */
export function startNavigation(simulate = false): void {
  const state = useApp.getState();
  if (state.route.status !== 'ready' || !state.destination) return;
  index = indexRoute(state.route.route.coordinates, state.route.route.steps);
  enteredFollowView = false;
  spoken = new Set(['0f', '0n']);
  offRouteFixes = 0;
  state.set({
    nav: { status: 'active', progress: null, following: true, rerouting: false, rerouted: false, muted: state.nav?.muted ?? false, simulating: simulate },
    recents: addRecent(state.recents, state.destination),
  });
  void keepAwake(true);
  say(stepText(state.route.route.steps[0], i18n.t));
  if (simulate) {
    startSimulation(index, TUNING[state.mode].simSpeed, (p, h) => onFix(p, h, 'sim'));
  } else {
    const start = state.position ?? state.route.route.coordinates[0];
    onFix(start, state.heading);
  }
}

export function endNavigation(): void {
  stopSimulation();
  stopSpeaking();
  void keepAwake(false);
  clearTimeout(reroutedTimer);
  index = null;
  useApp.getState().set({ nav: null });
  resetCamera();
}

/** The user panned the map: stop following until they tap re-center. */
export function pauseFollowing(): void {
  if (useApp.getState().nav?.following) patchNav({ following: false });
}

export function recenter(): void {
  enteredFollowView = false; // ease back into the navigation view
  patchNav({ following: true });
  const { position, heading } = useApp.getState();
  if (position) onFix(position, heading, useApp.getState().nav?.simulating ? 'sim' : 'gps');
}

export function toggleMute(): void {
  const muted = !useApp.getState().nav?.muted;
  if (muted) stopSpeaking();
  patchNav({ muted });
}
