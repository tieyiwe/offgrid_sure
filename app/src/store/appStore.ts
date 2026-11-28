/**
 * App state (Zustand). Kept flat and serialisable so it survives rotation / layout changes:
 * layouts re-render from this store instead of holding their own state.
 */
import { create } from 'zustand';
import type { RouteResponse, RouteError } from '../routing/engine';
import type { LonLat } from '../routing/geo';
import type { TravelMode } from '../routing/snap';
import type { RankedHit } from '../search/query';
import type { PackManifest } from '../pack/manifest';
import type { Progress } from '../nav/progress';
import { loadRecents, type Recent } from '../lib/recents';

export type PackState =
  | { status: 'checking' }
  | { status: 'missing' }
  | { status: 'installing'; file: string; percent: number }
  | { status: 'error'; error: string }
  | { status: 'ready'; manifest: PackManifest; tilesKey: string };

export interface Destination {
  name: string;
  subtitle: string;
  point: LonLat;
}

export type RouteState =
  | { status: 'idle' }
  | { status: 'calculating' }
  | { status: 'error'; error: RouteError | string }
  | { status: 'ready'; route: RouteResponse };

export interface NavState {
  status: 'active' | 'arrived';
  progress: Progress | null;
  /** Camera follows the user; turned off when they pan the map. */
  following: boolean;
  rerouting: boolean;
  /** Shown briefly after an automatic reroute. */
  rerouted: boolean;
  muted: boolean;
  simulating: boolean;
}

interface AppState {
  pack: PackState;
  /** Last GPS fix, or null when unknown. */
  position: LonLat | null;
  /** Direction of travel in degrees from GPS (null when standing still or unknown). */
  heading: number | null;
  positionError: 'denied' | 'unavailable' | null;
  /** Map centre, used as search bias and fallback start point. */
  mapCenter: LonLat | null;
  query: string;
  results: RankedHit[];
  destination: Destination | null;
  mode: TravelMode;
  route: RouteState;
  /** Turn-by-turn navigation, null when not navigating. */
  nav: NavState | null;
  /** Recently routed destinations, newest first (on-device only). */
  recents: Recent[];
  set: (patch: Partial<Omit<AppState, 'set'>>) => void;
}

export const useApp = create<AppState>((set) => ({
  pack: { status: 'checking' },
  position: null,
  heading: null,
  positionError: null,
  mapCenter: null,
  query: '',
  results: [],
  destination: null,
  mode: 'drive',
  route: { status: 'idle' },
  nav: null,
  recents: loadRecents(),
  set: (patch) => set(patch),
}));
