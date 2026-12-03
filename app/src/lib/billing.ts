/**
 * Paid maps (Stripe). No accounts and nothing personal on our server:
 *  - Checkout happens on Stripe's own page; card details never touch OffgridSure.
 *  - After paying, the phone receives a signed license (kept on this phone only) and a
 *    restore code, also printed on Stripe's receipt email, to unlock a new phone.
 *  - Map downloads send the license; the server checks it. Maps already on the phone keep
 *    working offline forever, license or not (never lock a map while offline).
 *
 * Everything here is inert until PAYMENTS_ON (VITE_PAYMENTS=on at build time).
 */
import { setDownloadToken } from '../pack/resumable';

export const PAYMENTS_ON = (import.meta.env.VITE_PAYMENTS as string | undefined) === 'on';

export type TierId = 1 | 2 | 3;

/** The three plans. Prices are display text; Stripe holds the real prices (site/wrangler.jsonc). */
/** `devices`: phones that can use the plan at once (site/api.js DEVICES). */
export const TIERS: { id: TierId; maps: number | 'all'; contacts: number; devices: number; price: string }[] = [
  { id: 1, maps: 1, contacts: 3, devices: 1, price: '$9.99' },
  { id: 2, maps: 5, contacts: 5, devices: 5, price: '$26.99' },
  { id: 3, maps: 'all', contacts: 10, devices: 10, price: '$89.99' },
];

/** SOS contacts without a purchase (SOS is free in every plan, never locked). */
export const FREE_CONTACTS = 3;

export interface License {
  /** Restore code, e.g. "K7QM-3XRD-9PLA". */
  code: string;
  tier: TierId;
  /** States chosen so far (tiers 1 and 2). */
  states: string[];
}

const KEY = 'license';

/** Key details the phone needs to keep its key fresh (see `refreshLicense`). */
interface KeyInfo {
  code?: string;
  /** This phone's key generation: a newer key replaces the older one on the server. */
  gen?: number;
  /** Issued / expires, in seconds. */
  iat?: number;
  exp?: number;
}

function payload(token: string): Partial<License> & KeyInfo {
  const body = token.split('.')[0].replace(/-/g, '+').replace(/_/g, '/');
  return JSON.parse(atob(body)) as Partial<License> & KeyInfo;
}

/** The license payload, decoded (the server checks the signature; the phone only reads it). */
function decode(token: string): License | null {
  try {
    const p = payload(token);
    return typeof p.code === 'string' && (p.tier === 1 || p.tier === 2 || p.tier === 3) && Array.isArray(p.states)
      ? { code: p.code, tier: p.tier, states: p.states.filter((s) => typeof s === 'string') } : null;
  } catch {
    return null;
  }
}

export function licenseToken(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

export function currentLicense(): License | null {
  const t = licenseToken();
  return t ? decode(t) : null;
}

function save(token: string): License {
  const lic = decode(token);
  if (!lic) throw new Error('bad-license');
  try { localStorage.setItem(KEY, token); } catch { /* private mode: works for this visit */ }
  setDownloadToken(token);
  return lic;
}

export const tierOf = (lic: License | null) => (lic ? TIERS.find((t) => t.id === lic.tier)! : null);

/** SOS contacts this phone may store. */
export function contactLimit(): number {
  if (!PAYMENTS_ON) return FREE_CONTACTS;
  return tierOf(currentLicense())?.contacts ?? FREE_CONTACTS;
}

/** Whether `stateId` can be downloaded now, and if not, why. */
export function canDownload(stateId: string): 'ok' | 'buy' | 'full' {
  if (!PAYMENTS_ON) return 'ok';
  const lic = currentLicense();
  const tier = tierOf(lic);
  if (!lic || !tier) return 'buy';
  if (tier.maps === 'all' || lic.states.includes(stateId)) return 'ok';
  return lic.states.length < tier.maps ? 'ok' : 'full';
}

/** A phone already using a plan, as the server lists it when all of the plan's phones are used. */
export interface PlanDevice {
  /** First 8 characters of the phone's random id (enough to pick it, useless to anyone else). */
  id: string;
  label: string;
  /** Last time it unlocked or downloaded (ms). */
  seen: number;
}

/** A server refusal, with its details (`devices` for devices-full, `retryAt` for swap-limit). */
export class BillingError extends Error {
  constructor(code: string, readonly data: { devices?: PlanDevice[]; limit?: number; retryAt?: number } = {}) {
    super(code);
  }
}

async function post<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(`/api/${path}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), cache: 'no-store',
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new BillingError(data.error ?? `http-${res.status}`, data as BillingError['data']);
  return data;
}

// ---------- this phone ----------

const DEVICE_KEY = 'device';
const PENDING_KEY = 'pendingState';

/**
 * A random id for this phone (never derived from the hardware or anything personal), so a plan
 * can be used on its number of phones and no more. Kept with the license; a reinstall makes a
 * new one, which simply takes the old phone's place (see `restore(code, replace)`).
 */
export function deviceId(): string {
  try {
    const have = localStorage.getItem(DEVICE_KEY);
    if (have && /^[a-f0-9]{32}$/.test(have)) return have;
  } catch { /* private mode */ }
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  const id = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  try { localStorage.setItem(DEVICE_KEY, id); } catch { /* works for this visit */ }
  return id;
}

/** A plain name for this phone so people can tell their phones apart ("iPhone · Safari"). */
export function deviceLabel(): string {
  const ua = navigator.userAgent;
  const os = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android'
    : /Mac OS X/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : /Linux/.test(ua) ? 'Linux' : 'Phone';
  const br = /Edg\//.test(ua) ? 'Edge' : /SamsungBrowser/.test(ua) ? 'Samsung Internet' : /Firefox|FxiOS/.test(ua) ? 'Firefox'
    : /CriOS|Chrome/.test(ua) ? 'Chrome' : /Safari/.test(ua) ? 'Safari' : 'Browser';
  return `${os} · ${br}`;
}

const thisDevice = (replace?: string) => ({ device: deviceId(), label: deviceLabel(), ...(replace ? { replace } : {}) });

/** The generation of the key this phone holds for `code`, so restoring on the same phone is free. */
function heldGen(code: string): number | undefined {
  const t = licenseToken();
  try {
    const p = t ? payload(t) : null;
    return p && p.code === code && Number.isInteger(p.gen) ? p.gen : undefined;
  } catch {
    return undefined;
  }
}

/** The state someone picked before paying, downloaded as soon as they come back from checkout. */
export function setPendingState(id: string | null): void {
  try {
    if (id) localStorage.setItem(PENDING_KEY, id);
    else localStorage.removeItem(PENDING_KEY);
  } catch { /* ignore */ }
}
export function pendingState(): string | null {
  try {
    return localStorage.getItem(PENDING_KEY);
  } catch {
    return null;
  }
}

/** Sends the user to Stripe's checkout page for a plan. */
export async function startCheckout(tier: TierId, news = false): Promise<void> {
  // `news`: the buyer ticked "Send me OffgridSure news" (unticked by default).
  const { url } = await post<{ url: string }>('checkout', { tier, news });
  if (!url.startsWith('https://checkout.stripe.com/')) throw new Error('bad-checkout-url');
  location.assign(url);
}

const PAID_KEY = 'paidSession';

/**
 * After Stripe sends the user back (#paid=<session>): fetch the license. Null if not a return.
 * The session id leaves the address bar at once (never in history) but is kept on the phone
 * until the license arrives, so a failed claim (no signal) is retried on the next start.
 */
export async function claimFromReturn(): Promise<License | 'cancelled' | null> {
  const m = /[#&]paid=([A-Za-z0-9_]+)/.exec(location.hash);
  if (m) history.replaceState(null, '', location.pathname);
  if (m?.[1] === 'cancel') return 'cancelled';
  let session = m?.[1] ?? null;
  try {
    if (session) localStorage.setItem(PAID_KEY, session);
    else session = localStorage.getItem(PAID_KEY);
  } catch { /* private mode: this visit only */ }
  if (!session) return null;
  const { token } = await post<{ token: string }>('license', { session, ...thisDevice() });
  try { localStorage.removeItem(PAID_KEY); } catch { /* ignore */ }
  return save(token);
}

/**
 * Restores a purchase on this phone from its restore code. When all of the plan's phones are
 * used, the server answers devices-full with the list; `replace` (one of their ids) moves the
 * plan from that phone to this one (a few times a month at most, so a code can't be passed around).
 */
export async function restore(code: string, replace?: string): Promise<License> {
  const clean = code.trim().toUpperCase();
  const { token } = await post<{ token: string }>('restore', { code: clean, gen: heldGen(clean), ...thisDevice(replace) });
  return save(token);
}

/** Emails the receipt(s) with the restore code again to the address used at checkout. Always "ok". */
export async function emailMyCode(email: string): Promise<void> {
  await post('find-code', { email: email.trim() });
}

/** Forgets the license on this phone (it was moved to another phone). Maps stay. */
export function dropLicense(): void {
  try { localStorage.removeItem(KEY); } catch { /* ignore */ }
  setDownloadToken(null);
}

/** Adds a state to a 1- or 5-map plan (once per state) before its first download. */
export async function claimState(stateId: string): Promise<void> {
  const lic = currentLicense();
  const tier = tierOf(lic);
  if (!PAYMENTS_ON || !lic || !tier || tier.maps === 'all' || lic.states.includes(stateId)) return;
  const { token } = await post<{ token: string }>('assign', { token: licenseToken(), state: stateId });
  save(token);
}

const DAY_MS = 86_400_000;
let refreshing: Promise<void> | null = null;

/**
 * Keeps this phone's key fresh before a download. Keys last 14 days and each phone slot accepts
 * only its newest key, so a copy of this phone's data stops working once this phone refreshes.
 * Refreshes when the key is a day old or has under a week left (or predates expiry). Offline:
 * does nothing (maps on the phone never need a key). Calls are shared, never run twice at once.
 */
export function refreshLicense(): Promise<void> {
  if (!PAYMENTS_ON) return Promise.resolve();
  refreshing ??= (async () => {
    const token = licenseToken();
    if (!token) return;
    let p: KeyInfo;
    try { p = payload(token); } catch { return; }
    const now = Date.now();
    const fresh = p.iat !== undefined && p.exp !== undefined && now - p.iat * 1000 < DAY_MS && p.exp * 1000 - now > 7 * DAY_MS;
    if (fresh) return;
    try {
      const { token: next } = await post<{ token: string }>('refresh', { token });
      save(next);
    } catch (err) {
      // The plan moved to another phone, a newer copy took this slot, or it was refunded.
      if (err instanceof BillingError && (err.message === 'device-removed' || err.message === 'revoked')) {
        dropLicense();
        throw err;
      }
      // No signal or a server hiccup: keep the current key (it may still be valid).
    }
  })().finally(() => { refreshing = null; });
  return refreshing;
}

/** Sets the download license at start-up. */
export function initBilling(): void {
  if (PAYMENTS_ON) setDownloadToken(licenseToken());
}
