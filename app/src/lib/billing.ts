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
export const TIERS: { id: TierId; maps: number | 'all'; contacts: number; price: string }[] = [
  { id: 1, maps: 1, contacts: 3, price: '$9.99' },
  { id: 2, maps: 5, contacts: 5, price: '$26.99' },
  { id: 3, maps: 'all', contacts: 10, price: '$89.99' },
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

/** The license payload, decoded (the server checks the signature; the phone only reads it). */
function decode(token: string): License | null {
  try {
    const body = token.split('.')[0].replace(/-/g, '+').replace(/_/g, '/');
    const p = JSON.parse(atob(body)) as Partial<License>;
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

async function post<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(`/api/${path}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), cache: 'no-store',
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(data.error ?? `http-${res.status}`);
  return data;
}

/** Sends the user to Stripe's checkout page for a plan. */
export async function startCheckout(tier: TierId): Promise<void> {
  const { url } = await post<{ url: string }>('checkout', { tier });
  if (!url.startsWith('https://checkout.stripe.com/')) throw new Error('bad-checkout-url');
  location.assign(url);
}

/** After Stripe sends the user back (#paid=<session>): fetch the license. Null if not a return. */
export async function claimFromReturn(): Promise<License | 'cancelled' | null> {
  const m = /[#&]paid=([A-Za-z0-9_]+)/.exec(location.hash);
  if (!m) return null;
  history.replaceState(null, '', location.pathname); // never claim twice, keep the id out of history
  if (m[1] === 'cancel') return 'cancelled';
  const { token } = await post<{ token: string }>('license', { session: m[1] });
  return save(token);
}

/** Restores a purchase on this phone from its restore code. */
export async function restore(code: string): Promise<License> {
  const { token } = await post<{ token: string }>('restore', { code: code.trim().toUpperCase() });
  return save(token);
}

/** Adds a state to a 1- or 5-map plan (once per state) before its first download. */
export async function claimState(stateId: string): Promise<void> {
  const lic = currentLicense();
  const tier = tierOf(lic);
  if (!PAYMENTS_ON || !lic || !tier || tier.maps === 'all' || lic.states.includes(stateId)) return;
  const { token } = await post<{ token: string }>('assign', { token: licenseToken(), state: stateId });
  save(token);
}

/** Sets the download license at start-up. */
export function initBilling(): void {
  if (PAYMENTS_ON) setDownloadToken(licenseToken());
}
