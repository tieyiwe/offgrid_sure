/**
 * App state (Zustand). Kept flat and serialisable so it survives rotation / layout changes:
 * layouts re-render from this store instead of holding their own state.
 */
import { loadPrep, type PrepState } from '../lib/prepState';
import { currentLicense, type License } from '../lib/billing';
import { create } from 'zustand';
import type { RouteResponse, RouteError } from '../routing/engine';
import type { LonLat } from '../routing/geo';
import type { TravelMode } from '../routing/snap';
import type { RankedHit } from '../search/query';
import type { PackManifest } from '../pack/manifest';
import type { Progress } from '../nav/progress';
import { loadRecents, type Recent } from '../lib/recents';
import { loadProfile, type Profile } from '../lib/profile';
import { loadTrail, type Trail } from '../lib/trail';
import type { SupportIssue } from '../lib/support';

export type Tab = 'map' | 'help' | 'trail' | 'packs' | 'me';

/** One installed, opened state pack. */
export interface Region {
  manifest: PackManifest;
  /** pmtiles:// URL registered for the map. */
  tilesKey: string;
  /** Storage key (id@version~nonce) of the installed files and search DB. */
  key: string;
  /** Road graph file, loaded into the routing worker only when a route needs it. */
  graph: File;
}

export type PackState =
  | { status: 'checking' }
  | { status: 'missing' }
  | { status: 'installing'; file: string; percent: number }
  | { status: 'error'; error: string }
  /** The app is already open in another tab/window (on-device storage allows one at a time). */
  | { status: 'elsewhere' }
  /** A map is installed but could not be opened (never shown as "download again"). */
  | { status: 'openError'; error: string }
  | { status: 'ready'; regions: Region[] };

export interface Destination {
  name: string;
  subtitle: string;
  point: LonLat;
  /** Private (home): never kept in recent places, where it would show without the phone lock. */
  private?: boolean;
}

export type RouteState =
  | { status: 'idle' }
  | { status: 'calculating' }
  | { status: 'error'; error: RouteError | string }
  | { status: 'ready'; route: RouteResponse };

export type PackUpdate =
  | { status: 'available'; manifest: PackManifest }
  | { status: 'updating'; percent: number }
  | { status: 'done' }
  | { status: 'error'; error: string };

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
  /** When `position` was fixed (ms). An SOS says so when the fix is old (GPS lost in a canyon, a tunnel). */
  positionAt: number | null;
  /** Direction of travel in degrees from GPS (null when standing still or unknown). */
  heading: number | null;
  positionError: 'denied' | 'unavailable' | null;
  /** Map centre, used as search bias and fallback start point. */
  mapCenter: LonLat | null;
  query: string;
  results: RankedHit[];
  /** Set when results come from typo correction (`corrected`) or any-word matching (`close`). */
  searchNote: { corrected?: string; close?: boolean; outside?: { id: string; name: string } } | null;
  /** Pre-fills the "Add a state" search on the maps tab (e.g. after "Get the Texas map"). */
  packsQuery: string;
  destination: Destination | null;
  mode: TravelMode;
  route: RouteState;
  /** Turn-by-turn navigation, null when not navigating. */
  nav: NavState | null;
  /** Recently routed destinations, newest first (on-device only). */
  recents: Recent[];
  tab: Tab;
  profile: Profile;
  trail: Trail;
  /** Full-screen SOS + emergency card + tools. */
  sosOpen: boolean;
  /** Full-screen Emergency Prep Mode (checklist, ready routes, supplies). */
  prepOpen: boolean;
  /** Emergency Prep Mode state (on-device only). */
  prep: PrepState;
  /** Paid-maps license on this phone (lib/billing.ts), null if none. */
  license: License | null;
  /** Full-screen plans (buy / restore); `plansThanks` shows the restore code after checkout. */
  plansOpen: boolean;
  plansThanks: boolean;
  /** Full-screen "Contact support" form; `supportIssue` pre-selects the issue (e.g. from a failed download). */
  supportOpen: boolean;
  /** Full-screen quick start (test it in Airplane mode), shown once after the first map download. */
  quickStartOpen: boolean;
  supportIssue: SupportIssue | null;
  /** Open "download now or wait for Wi-Fi?" question (lib/dataPrompt.ts). */
  dataPrompt: { bytes: number | null; cellular: boolean } | null;
  /** The state someone tried to download before choosing a plan (named on the plans screen). */
  plansFor: { id: string; name: string; full: boolean } | null;
  /** Plan to highlight (from the website's "Get Family" button: /app/#plan=2). */
  plansTier: 1 | 2 | 3 | null;
  /** A state to download right away (picked before checkout); the maps screen or first-run screen starts it. */
  autoInstall: string | null;
  /** Private info opened with the phone lock for this session. */
  unlocked: boolean;
  /** Phone full-screen search view (results above the keyboard). */
  searchOpen: boolean;
  /** Transient message (toast). */
  toast: string | null;
  /** Device has a network connection. */
  online: boolean;
  /** Help list category chosen from a home-sheet tile. */
  helpCategory: string;
  /** Per state id: newer map data on the server, or an update in progress. */
  packUpdates: Record<string, PackUpdate>;
  /** A new app version is downloaded and waiting for one tap. */
  appUpdateReady: boolean;
  set: (patch: Partial<Omit<AppState, 'set'>>) => void;
}

export const useApp = create<AppState>((set) => ({
  pack: { status: 'checking' },
  position: null,
  positionAt: null,
  heading: null,
  positionError: null,
  mapCenter: null,
  query: '',
  results: [],
  searchNote: null,
  packsQuery: '',
  destination: null,
  mode: 'drive',
  route: { status: 'idle' },
  nav: null,
  recents: loadRecents(),
  tab: 'map',
  profile: loadProfile(),
  trail: loadTrail(),
  sosOpen: false,
  prepOpen: false,
  prep: loadPrep(),
  license: currentLicense(),
  plansOpen: false,
  plansThanks: false,
  supportOpen: false,
  quickStartOpen: false,
  supportIssue: null,
  dataPrompt: null,
  plansFor: null,
  plansTier: null,
  autoInstall: null,
  unlocked: false,
  searchOpen: false,
  toast: null,
  online: navigator.onLine,
  helpCategory: 'hospital',
  packUpdates: {},
  appUpdateReady: false,
  set: (patch) => set(patch),
}));
