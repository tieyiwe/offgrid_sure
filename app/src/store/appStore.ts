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

interface AppState {
  pack: PackState;
  /** Last GPS fix, or null when unknown. */
  position: LonLat | null;
  positionError: 'denied' | 'unavailable' | null;
  /** Map centre, used as search bias and fallback start point. */
  mapCenter: LonLat | null;
  query: string;
  results: RankedHit[];
  destination: Destination | null;
  mode: TravelMode;
  route: RouteState;
  set: (patch: Partial<Omit<AppState, 'set'>>) => void;
}

export const useApp = create<AppState>((set) => ({
  pack: { status: 'checking' },
  position: null,
  positionError: null,
  mapCenter: null,
  query: '',
  results: [],
  destination: null,
  mode: 'drive',
  route: { status: 'idle' },
  set: (patch) => set(patch),
}));
