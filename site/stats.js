/**
 * Anonymous usage counts for the owner admin (Cloudflare Workers Analytics Engine).
 *
 * One count holds the kind of event and coarse, non-identifying context:
 *   blob1 event      page | app | download | checkout | claim | restore | support
 *   blob2 detail     page path ("/faq") or state id ("us-md"); "" otherwise
 *   blob3 country    two-letter country from Cloudflare (e.g. "US"); never a city or coordinates
 *   blob4 region     state/province code from Cloudflare (e.g. "MD")
 *   blob5 device     phone | tablet | desktop
 *   blob6 os         iOS | Android | Windows | macOS | Linux | ChromeOS | Other
 *   blob7 plan       downloads only: 1 | 2 | 3 (paid plan), free (payments off), unlock (disaster unlock)
 *   blob8 entry      "1" when a page/app load starts a visit (arrived from outside the site)
 * Never stored: IP address, cookies, device ids, the user agent string, referrer, city, coordinates.
 * Visits are counted without cookies: a page opened from outside the site (typed, bookmark, search
 * result, link elsewhere) starts a visit; clicks between our own pages don't.
 * The app itself sends nothing (it works offline); only requests reaching the server are counted.
 * Read back by site/admin.js (usageStats) through the Analytics Engine SQL API.
 */

export const DATASET = 'offgridsure_stats';

/** Public site pages we count; anything else (typos, probes) is ignored. */
const PAGE_RE = /^\/(?:[a-z0-9-]{1,60})?$/;

/** Crawlers and link previews: not people, so not counted (the user agent is read, never stored). */
const BOT_RE = /bot|crawl|spider|slurp|preview|facebookexternalhit|embedly|headless|lighthouse|monitor|curl|wget|python|java\/|go-http|okhttp/i;

/** Plan of a map download, set by site/api.js while it checks the license. */
const plans = new WeakMap();
export const markPlan = (request, plan) => plans.set(request, String(plan));

/** A browser opening a page (not a script, prefetch or crawler). */
function isPersonViewing(request) {
  if (request.method !== 'GET') return false;
  if (BOT_RE.test(request.headers.get('User-Agent') ?? '')) return false;
  const purpose = `${request.headers.get('Sec-Purpose') ?? ''}${request.headers.get('Purpose') ?? ''}`;
  if (/prefetch|prerender/i.test(purpose)) return false;
  const dest = request.headers.get('Sec-Fetch-Dest');
  return dest ? dest === 'document' : /text\/html/.test(request.headers.get('Accept') ?? '');
}

/** Phone, tablet or desktop, and the OS family: from the user agent, which is then dropped. */
export function deviceOf(ua = '') {
  const os = /iPhone|iPad|iPod/.test(ua) ? 'iOS' : /Android/.test(ua) ? 'Android' : /CrOS/.test(ua) ? 'ChromeOS'
    : /Windows/.test(ua) ? 'Windows' : /Mac OS X|Macintosh/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : 'Other';
  const device = /iPad|Tablet/.test(ua) || (/Android/.test(ua) && !/Mobile/.test(ua)) ? 'tablet'
    : /Mobi|iPhone|iPod|Android/.test(ua) ? 'phone' : 'desktop';
  return { device, os };
}

/** Which event (if any) a finished request counts as: [event, detail]. Exported for tests. */
export function eventFor(request, url, status) {
  const p = url.pathname;
  // 304 = a returning visitor's browser revalidating a page: still a view.
  if (status !== 200 && status !== 206 && !(status === 304 && request.method === 'GET' && !p.startsWith('/packs/'))) return null;
  if (request.method === 'POST') {
    const api = { '/api/checkout': 'checkout', '/api/license': 'claim', '/api/restore': 'restore', '/api/support': 'support' }[p];
    return api ? [api, ''] : null;
  }
  if (request.method !== 'GET') return null;
  const pack = /^\/packs\/(us-[a-z]{2})\/map\.pmtiles$/.exec(p);
  if (pack) {
    // Only the start of a download: resumed or parallel range requests would count it twice.
    const range = request.headers.get('Range');
    return !range || /^bytes=0-/.test(range) ? ['download', pack[1]] : null;
  }
  if (!isPersonViewing(request)) return null;
  if (p === '/app/' || p === '/app/index.html') return ['app', ''];
  if (p.startsWith('/app/')) return null;
  const page = p.replace(/\.html$/, '').replace(/\/index$/, '/');
  return PAGE_RE.test(page) ? ['page', page || '/'] : null;
}

/** The data point for a request, or null. Exported for tests. */
export function pointFor(request, url, status) {
  const ev = eventFor(request, url, status);
  if (!ev) return null;
  const cf = request.cf ?? {};
  const { device, os } = deviceOf(request.headers.get('User-Agent') ?? '');
  const site = request.headers.get('Sec-Fetch-Site');
  const entry = (ev[0] === 'page' || ev[0] === 'app') && site !== 'same-origin' && site !== 'same-site' ? '1' : '0';
  const clean = (v, n) => (typeof v === 'string' && /^[A-Za-z0-9-]{1,8}$/.test(v) ? v.slice(0, n) : '');
  return {
    blobs: [ev[0], ev[1], clean(cf.country, 2), clean(cf.regionCode, 3), device, os, ev[0] === 'download' ? plans.get(request) ?? '' : '', entry],
    doubles: [1],
    indexes: [ev[0]],
  };
}

/** Counts one event. Never throws: counting must not break the site. */
export function track(env, request, url, status) {
  try {
    const point = pointFor(request, url, status);
    if (point && env.STATS) env.STATS.writeDataPoint(point);
  } catch {
    /* counting is best effort */
  }
}
