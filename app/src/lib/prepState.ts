/**
 * Emergency Prep Mode: get ready while you still have signal and power.
 *
 * - Readiness checks the app can verify itself (map covers you and is current, home, SOS
 *   contacts, emergency card, location, storage kept, battery, routes ready).
 * - A household supplies checklist based on Ready.gov's basic kit (ticked by hand).
 * - "Ready routes": the nearest hospital and shelter (and home) found and routed now, offline,
 *   so they open with one tap later.
 * - Battery saver while the mode is on: GPS at lower power and the screen allowed to sleep,
 *   except during navigation.
 * Everything stays on the device (SPEC: no personal data leaves the phone).
 */
import type { LonLat } from '../routing/geo';
import type { Profile } from './profile';
import { sosContacts } from './profile';
import { loadJson, saveJson } from './storage';

export const SUPPLIES = [
  'water', 'food', 'meds', 'firstAid', 'flashlight', 'radio', 'powerBank', 'cash', 'documents', 'clothes', 'fuel', 'pets',
] as const;
export type Supply = (typeof SUPPLIES)[number];

export type ReadyKind = 'hospital' | 'shelter' | 'home';

export interface ReadyRoute {
  kind: ReadyKind;
  name: string;
  point: LonLat;
  /** Metres and seconds by car, when a route was found. */
  distance: number | null;
  duration: number | null;
}

export interface PrepState {
  active: boolean;
  /** When the mode was switched on (ms), for the "on since" line. */
  since: number | null;
  /** People in the household, for water/food amounts. */
  people: number;
  supplies: Partial<Record<Supply, boolean>>;
  /** GPS at lower power and screen may sleep (except while navigating) while the mode is on. */
  batterySaver: boolean;
  readyRoutes: ReadyRoute[];
  /** Where the ready routes were computed from, and when. */
  routesFrom: LonLat | null;
  routesAt: number | null;
}

export const EMPTY_PREP: PrepState = {
  active: false, since: null, people: 2, supplies: {}, batterySaver: true, readyRoutes: [], routesFrom: null, routesAt: null,
};

export const loadPrep = (): PrepState => loadJson('prep', EMPTY_PREP);
export const savePrep = (p: PrepState): void => saveJson('prep', p);

/** Ready.gov: one gallon of water per person per day, for at least 3 days. */
export const waterGallons = (people: number, days = 3) => Math.max(1, people) * days;

export type CheckId = 'map' | 'mapCurrent' | 'home' | 'contacts' | 'card' | 'location' | 'storage' | 'battery' | 'routes';
export interface Check {
  id: CheckId;
  ok: boolean;
  /** Unknown (e.g. no Battery API on iPhone): shown as a tip, not counted against the score. */
  unknown?: boolean;
}

export interface ReadinessInput {
  profile: Profile;
  /** A downloaded state covers the user's position (or home, when position is unknown). */
  mapCovers: boolean;
  /** Newer map data is waiting to be installed. */
  updateWaiting: boolean;
  locationOk: boolean;
  persisted: boolean | null;
  battery: { level: number; charging: boolean } | null;
  prep: PrepState;
}

/** The checks shown at the top of the Prep screen, in order of importance. */
export function readiness(i: ReadinessInput): Check[] {
  const card = i.profile.name.trim() !== '' && i.profile.bloodType.trim() !== '';
  return [
    { id: 'map', ok: i.mapCovers },
    { id: 'mapCurrent', ok: !i.updateWaiting },
    { id: 'location', ok: i.locationOk },
    { id: 'home', ok: i.profile.home !== null },
    { id: 'contacts', ok: sosContacts(i.profile).length > 0 },
    { id: 'card', ok: card },
    { id: 'routes', ok: i.prep.readyRoutes.length > 0 },
    { id: 'storage', ok: i.persisted === true, unknown: i.persisted === null },
    { id: 'battery', ok: !!i.battery && (i.battery.charging || i.battery.level >= 0.8), unknown: i.battery === null },
  ];
}

/** Share of the countable checks that pass, 0..1. */
export function readinessScore(checks: Check[]): { done: number; total: number } {
  const counted = checks.filter((c) => !c.unknown);
  return { done: counted.filter((c) => c.ok).length, total: counted.length };
}
