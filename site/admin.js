/**
 * Owner admin at https://admin.offgridsure.com/admin_pro (see site/ADMIN.md). Every other /admin… path,
 * including the old /admin, answers 404.
 *
 * Security, in layers:
 *  1. Cloudflare Access (Zero Trust) sits in front of /admin*: nobody reaches the Worker without
 *     logging in with an allowed email.
 *  2. The Worker checks Access's signed JWT itself (Cf-Access-Jwt-Assertion, RS256 against the
 *     team's published keys, aud/iss/exp/nbf) and that the email is in ADMIN_EMAILS.
 *     Not configured (ACCESS_TEAM / ACCESS_AUD / ADMIN_EMAILS missing) => 404, fail closed.
 *  3. The JSON API only answers same-origin requests carrying `X-Admin: 1` (and a JSON body for
 *     POST), so another site cannot drive it with a logged-in owner's browser (CSRF).
 *  4. Writes are rate limited and appended to an audit log in R2 `.admin/audit/<yyyy-mm>.jsonl`.
 *
 * Nothing here stores anything about customers: licenses are the existing
 * `.licenses/<CODE>.json` records; owner settings live in `.admin/config.json`.
 * Secrets (Stripe key etc.) are only used server-side and never sent to the page.
 */
import {
  CODE_RE, CONFIG_KEY, SWAPS_PER_30_DAYS, TIERS, deviceLimit, disasterUnlocked, loadConfig, loadDownloads, loadRecord, newCode, recordKey, paymentsOn, saveRecord, setConfigCache, stripe,
} from './api.js';
import { buildNews, buildPlain, mailReady, normEmail, sendMail, unsubKey } from './mail.js';
import { DATASET as STATS_DATASET } from './stats.js';
import INDEX_HTML from './admin-ui/index.html';
import ADMIN_JS from './admin-ui/admin.js';
import ADMIN_CSS from './admin-ui/admin.css';
import ADMIN_ICON from './admin-ui/icon.svg';

/** Keep in step with app/src/pack/config.ts CATALOG (checked by site/test/admin.test.mjs). */
export const STATES = {
  'us-al': 'Alabama', 'us-ak': 'Alaska', 'us-az': 'Arizona', 'us-ar': 'Arkansas', 'us-ca': 'California', 'us-co': 'Colorado',
  'us-ct': 'Connecticut', 'us-de': 'Delaware', 'us-dc': 'District of Columbia', 'us-fl': 'Florida', 'us-ga': 'Georgia',
  'us-hi': 'Hawaii', 'us-id': 'Idaho', 'us-il': 'Illinois', 'us-in': 'Indiana', 'us-ia': 'Iowa', 'us-ks': 'Kansas',
  'us-ky': 'Kentucky', 'us-la': 'Louisiana', 'us-me': 'Maine', 'us-md': 'Maryland', 'us-ma': 'Massachusetts',
  'us-mi': 'Michigan', 'us-mn': 'Minnesota', 'us-ms': 'Mississippi', 'us-mo': 'Missouri', 'us-mt': 'Montana',
  'us-ne': 'Nebraska', 'us-nv': 'Nevada', 'us-nh': 'New Hampshire', 'us-nj': 'New Jersey', 'us-nm': 'New Mexico',
  'us-ny': 'New York', 'us-nc': 'North Carolina', 'us-nd': 'North Dakota', 'us-oh': 'Ohio', 'us-ok': 'Oklahoma',
  'us-or': 'Oregon', 'us-pa': 'Pennsylvania', 'us-ri': 'Rhode Island', 'us-sc': 'South Carolina', 'us-sd': 'South Dakota',
  'us-tn': 'Tennessee', 'us-tx': 'Texas', 'us-ut': 'Utah', 'us-vt': 'Vermont', 'us-va': 'Virginia', 'us-wa': 'Washington',
  'us-wv': 'West Virginia', 'us-wi': 'Wisconsin', 'us-wy': 'Wyoming',
};

const MAIN_HOST = 'offgridsure.com';

/**
 * Where the admin answers. With ADMIN_HOST set (admin.offgridsure.com) it lives on its own host,
 * away from the public site; ADMIN_ON_MAIN=on keeps the old offgridsure.com/admin_pro working
 * too, only while moving over (both hosts must be in the same Cloudflare Access application).
 */
export function adminHosts(env) {
  const own = /^[a-z0-9.-]+\.offgridsure\.com$/.test(env.ADMIN_HOST ?? '') ? env.ADMIN_HOST : null;
  return own ? (env.ADMIN_ON_MAIN === 'on' ? [own, MAIN_HOST] : [own]) : [MAIN_HOST];
}
const AUDIT_PREFIX = '.admin/audit/';
const LICENSE_PREFIX = '.licenses/';
const MAX_BODY = 8192;
const WRITES_PER_MIN = 20;
const REQUESTS_PER_MIN = 120;
const DAY = 86_400_000;

// ---------- responses ----------

const BASE_HEADERS = {
  'Cache-Control': 'no-store',
  'X-Robots-Tag': 'noindex, nofollow, noarchive',
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), interest-cohort=()',
};
const PAGE_CSP = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; " +
  "base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
const API_CSP = "default-src 'none'; frame-ancestors 'none'";

const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...BASE_HEADERS, 'Content-Security-Policy': API_CSP, 'Content-Type': 'application/json; charset=utf-8' },
});
const fail = (error, status, extra = {}) => json({ error, ...extra }, status);
const notFound = () => new Response('Not found', { status: 404, headers: { ...BASE_HEADERS, 'Content-Type': 'text/plain; charset=utf-8' } });
const forbidden = () => new Response('Forbidden', { status: 403, headers: { ...BASE_HEADERS, 'Content-Type': 'text/plain; charset=utf-8' } });

/** Where the admin lives. Cloudflare Access must protect this path (site/ADMIN.md). */
export const ADMIN_BASE = '/admin_pro';
const API_BASE = `${ADMIN_BASE}/api/`;
const PAGES = {
  [ADMIN_BASE]: [INDEX_HTML, 'text/html; charset=utf-8'],
  [`${ADMIN_BASE}/`]: [INDEX_HTML, 'text/html; charset=utf-8'],
  [`${ADMIN_BASE}/admin.js`]: [ADMIN_JS, 'text/javascript; charset=utf-8'],
  [`${ADMIN_BASE}/icon.svg`]: [ADMIN_ICON, 'image/svg+xml'],
  [`${ADMIN_BASE}/admin.css`]: [ADMIN_CSS, 'text/css; charset=utf-8'],
};

// ---------- Cloudflare Access JWT ----------

const b64urlBytes = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const b64urlJson = (s) => JSON.parse(new TextDecoder().decode(b64urlBytes(s)));

/** "myteam" or "myteam.cloudflareaccess.com" -> "myteam.cloudflareaccess.com"; null if malformed. */
export function teamDomain(team) {
  const t = String(team ?? '').trim().toLowerCase().replace(/^https:\/\//, '').replace(/\/+$/, '');
  const host = t.includes('.') ? t : `${t}.cloudflareaccess.com`;
  return /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.cloudflareaccess\.com$/.test(host) ? host : null;
}

const allowedEmails = (env) => String(env.ADMIN_EMAILS ?? '').split(',').map((e) => e.trim().toLowerCase()).filter((e) => e.includes('@'));

let certCache = { host: '', at: 0, keys: new Map() };
const CERT_TTL = 3_600_000;
const CERT_MIN_REFRESH = 30_000;

async function accessKey(host, kid) {
  const stale = certCache.host !== host || Date.now() - certCache.at > CERT_TTL;
  const unknown = !certCache.keys.has(kid) && Date.now() - certCache.at > CERT_MIN_REFRESH; // key rotation
  if (stale || unknown) {
    const res = await fetch(`https://${host}/cdn-cgi/access/certs`);
    if (!res.ok) throw new Error('certs-unavailable');
    const { keys = [] } = await res.json();
    const map = new Map();
    for (const jwk of keys) {
      if (jwk.kty !== 'RSA' || !jwk.kid) continue;
      const { kty, n, e } = jwk;
      map.set(jwk.kid, await crypto.subtle.importKey('jwk', { kty, n, e, alg: 'RS256', ext: true },
        { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']));
    }
    certCache = { host, at: Date.now(), keys: map };
  }
  return certCache.keys.get(kid) ?? null;
}

/** The admin's email if the Access token is valid and allowed; otherwise null. Throws if keys can't be fetched. */
export async function verifyAccess(env, token) {
  const host = teamDomain(env.ACCESS_TEAM);
  if (!host || typeof token !== 'string' || token.length > 8192) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  let header, payload;
  try {
    header = b64urlJson(parts[0]);
    payload = b64urlJson(parts[1]);
  } catch {
    return null;
  }
  if (header?.alg !== 'RS256' || typeof header.kid !== 'string') return null;
  const key = await accessKey(host, header.kid);
  if (!key) return null;
  let sig;
  try {
    sig = b64urlBytes(parts[2]);
  } catch {
    return null;
  }
  const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, sig, new TextEncoder().encode(`${parts[0]}.${parts[1]}`));
  if (!ok || !payload || typeof payload !== 'object') return null;
  const now = Date.now() / 1000;
  const aud = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  if (!aud.includes(env.ACCESS_AUD)) return null;
  if (payload.iss !== `https://${host}`) return null;
  if (typeof payload.exp !== 'number' || payload.exp < now - 30) return null;
  if (typeof payload.nbf === 'number' && payload.nbf > now + 30) return null;
  if (typeof payload.iat === 'number' && payload.iat > now + 30) return null;
  const email = typeof payload.email === 'string' ? payload.email.toLowerCase() : '';
  return email && allowedEmails(env).includes(email) ? email : null;
}

// ---------- request checks ----------

const counters = new Map(); // `${email}|${kind}` -> { minute, n }
function overLimit(email, kind, max) {
  const minute = Math.floor(Date.now() / 60_000);
  const k = `${email}|${kind}`;
  const c = counters.get(k);
  if (!c || c.minute !== minute) {
    counters.set(k, { minute, n: 1 });
    return false;
  }
  c.n += 1;
  return c.n > max;
}

/** Same-origin + custom header + JSON body: what a cross-site page can't send without a CORS preflight we never approve. */
function csrfOk(request, url) {
  if (request.headers.get('X-Admin') !== '1') return false;
  const site = request.headers.get('Sec-Fetch-Site');
  if (site && site !== 'same-origin') return false;
  const origin = request.headers.get('Origin');
  if (origin && origin !== url.origin) return false;
  if (request.method === 'POST') {
    if (!origin && site !== 'same-origin') return false;
    if (!/^application\/json(;|$)/i.test(request.headers.get('Content-Type') ?? '')) return false;
  }
  return true;
}

async function readBody(request) {
  const len = Number(request.headers.get('Content-Length') ?? 0);
  if (len > MAX_BODY) throw new BadInput('too-large');
  const text = await request.text();
  if (text.length > MAX_BODY) throw new BadInput('too-large');
  let body;
  try {
    body = JSON.parse(text || '{}');
  } catch {
    throw new BadInput('bad-json');
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new BadInput('bad-json');
  return body;
}

class BadInput extends Error {}
const need = (cond, error) => {
  if (!cond) throw new BadInput(error);
};
/** Single-line text without control characters, trimmed, at most `max` chars. */
function cleanText(v, max) {
  if (v === undefined || v === null) return '';
  need(typeof v === 'string', 'bad-text');
  const s = v.replace(/[\u0000-\u001f\u007f\u2028\u2029]/g, ' ').trim();
  need(s.length <= max, 'text-too-long');
  return s;
}
const parseCode = (v) => {
  const code = String(v ?? '').trim().toUpperCase();
  need(CODE_RE.test(code), 'bad-code');
  return code;
};
const parseTier = (v) => {
  const tier = Number(v);
  need(Number.isInteger(tier) && TIERS[tier], 'bad-tier');
  return tier;
};
const parseState = (v) => {
  need(typeof v === 'string' && Object.hasOwn(STATES, v), 'bad-state');
  return v;
};

// ---------- audit log ----------

async function audit(env, email, action, target, detail) {
  const now = new Date();
  const key = `${AUDIT_PREFIX}${now.toISOString().slice(0, 7)}.jsonl`;
  const line = JSON.stringify({ t: now.toISOString(), email, action, target, ...(detail ? { detail } : {}) }) + '\n';
  // R2 has no append: read, add the line, write back only if nobody wrote in between.
  for (let attempt = 0; attempt < 4; attempt++) {
    const obj = await env.SITE.get(key);
    const prev = obj ? await obj.text() : '';
    const opts = { httpMetadata: { contentType: 'application/x-ndjson' } };
    if (obj) opts.onlyIf = { etagMatches: obj.etag };
    const put = await env.SITE.put(key, prev + line, opts);
    if (put) return true;
  }
  // The action itself already happened: reporting it as failed would invite a retry (e.g. a second
  // batch of free codes). Log loudly instead; the admin's response still succeeds.
  console.error('audit-failed', action, target);
  return false;
}

async function readAudit(env, limit = 200) {
  const out = [];
  const d = new Date();
  for (let i = 0; i < 6 && out.length < limit; i++) {
    const month = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - i, 1)).toISOString().slice(0, 7);
    const obj = await env.SITE.get(`${AUDIT_PREFIX}${month}.jsonl`);
    if (!obj) continue;
    const lines = (await obj.text()).split('\n').filter(Boolean).reverse();
    for (const l of lines) {
      if (out.length >= limit) break;
      try {
        out.push(JSON.parse(l));
      } catch { /* skip a damaged line */ }
    }
  }
  return out;
}

// ---------- config ----------

async function readConfig(env) {
  const obj = await env.SITE.get(CONFIG_KEY);
  const cfg = obj ? await obj.json() : {};
  return cfg && typeof cfg === 'object' ? cfg : {};
}
async function writeConfig(env, cfg) {
  await env.SITE.put(CONFIG_KEY, JSON.stringify(cfg), { httpMetadata: { contentType: 'application/json' } });
  setConfigCache(cfg);
}
function activeUnlocks(cfg) {
  return Object.entries(cfg.disasterUnlock ?? {})
    .filter(([state]) => disasterUnlocked(cfg, state))
    .map(([state, until]) => ({ state, name: STATES[state] ?? state, until, note: cfg.disasterNotes?.[state] ?? '' }))
    .sort((a, b) => a.until.localeCompare(b.until));
}

/** What the owner needs to know before taking money; names only, never values. */
function setupChecks(env) {
  const key = String(env.STRIPE_SECRET_KEY ?? '');
  return {
    stripeKey: Boolean(key),
    stripeMode: /^(sk|rk)_live_/.test(key) ? 'live' : /^(sk|rk)_test_/.test(key) ? 'test' : key ? 'unknown' : 'missing',
    webhookSecret: Boolean(env.STRIPE_WEBHOOK_SECRET),
    licenseSecret: Boolean(env.LICENSE_SECRET),
    prices: [1, 2, 3].every((t) => /^price_/.test(String(env[`PRICE_TIER${t}`] ?? ''))),
  };
}

// ---------- Stripe ----------

const dashboardUrl = (pi) => `https://dashboard.stripe.com/${pi.livemode ? '' : 'test/'}payments/${pi.id}`;

async function findPayment(env, code) {
  if (!env.STRIPE_SECRET_KEY) return null;
  const q = new URLSearchParams({ query: `metadata['code']:'${code}'`, limit: '5' });
  const found = await stripe(env, 'GET', `payment_intents/search?${q}`);
  const pi = (found.data ?? []).find((p) => p.status === 'succeeded') ?? found.data?.[0];
  return pi ? {
    id: pi.id, status: pi.status, amount: pi.amount_received || pi.amount, currency: pi.currency,
    created: new Date(pi.created * 1000).toISOString(), tier: Number(pi.metadata?.tier) || null, url: dashboardUrl(pi),
  } : null;
}

const MAX_SEARCH_PAGES = 30; // Stripe calls per dashboard load stay under the Workers subrequest limit
const MAX_LIST_PAGES = 5;
let salesCache = { key: '', at: 0, value: null };

function emptyBucket() {
  return { count: 0, revenue: {}, byTier: { 1: { count: 0, revenue: {} }, 2: { count: 0, revenue: {} }, 3: { count: 0, revenue: {} } } };
}
const addMoney = (m, cur, amt) => {
  m[cur] = (m[cur] ?? 0) + amt;
};

async function salesSummary(env, tzOffset) {
  const cacheKey = String(tzOffset);
  if (salesCache.key === cacheKey && Date.now() - salesCache.at < 60_000) return salesCache.value;
  const now = Date.now();
  // Midnight today in the owner's time zone (offset in minutes, as from Date#getTimezoneOffset).
  const local = now - tzOffset * 60_000;
  const todayStart = local - (local % DAY) + tzOffset * 60_000;
  const windows = { today: todayStart, d7: now - 7 * DAY, d30: now - 30 * DAY, all: 0 };
  const out = Object.fromEntries(Object.keys(windows).map((k) => [k, emptyBucket()]));
  let other = 0;
  let truncated = false;
  let page;
  const daily = {};
  for (let i = 0; ; i++) {
    if (i >= MAX_SEARCH_PAGES) {
      truncated = true;
      break;
    }
    const q = new URLSearchParams({ query: "status:'succeeded'", limit: '100' });
    if (page) q.set('page', page);
    const res = await stripe(env, 'GET', `payment_intents/search?${q}`);
    for (const pi of res.data ?? []) {
      const tier = Number(pi.metadata?.tier);
      if (!TIERS[tier]) {
        other += 1;
        continue;
      }
      const t = pi.created * 1000;
      const amt = pi.amount_received || pi.amount || 0;
      if (t >= now - 90 * DAY) {
        // Per-day series for the charts, in the owner's time zone.
        const day = new Date(t - tzOffset * 60_000).toISOString().slice(0, 10);
        const d = (daily[day] ??= { count: 0, revenue: {} });
        d.count += 1;
        addMoney(d.revenue, pi.currency, amt);
      }
      for (const [w, start] of Object.entries(windows)) {
        if (t < start) continue;
        const b = out[w];
        b.count += 1;
        addMoney(b.revenue, pi.currency, amt);
        b.byTier[tier].count += 1;
        addMoney(b.byTier[tier].revenue, pi.currency, amt);
      }
    }
    if (!res.has_more || !res.next_page) break;
    page = res.next_page;
  }
  const refunds = { d30: 0, all: 0, amount: {}, truncated: false };
  let after;
  for (let i = 0; ; i++) {
    if (i >= MAX_LIST_PAGES) {
      refunds.truncated = true;
      break;
    }
    const q = new URLSearchParams({ limit: '100' });
    if (after) q.set('starting_after', after);
    const res = await stripe(env, 'GET', `refunds?${q}`);
    for (const r of res.data ?? []) {
      if (r.status !== 'succeeded') continue;
      refunds.all += 1;
      if (r.created * 1000 >= windows.d30) refunds.d30 += 1;
      addMoney(refunds.amount, r.currency, r.amount);
    }
    if (!res.has_more || !res.data?.length) break;
    after = res.data[res.data.length - 1].id;
  }
  const disputes = { all: 0, open: 0, truncated: false };
  after = undefined;
  for (let i = 0; ; i++) {
    if (i >= MAX_LIST_PAGES) {
      disputes.truncated = true;
      break;
    }
    const q = new URLSearchParams({ limit: '100' });
    if (after) q.set('starting_after', after);
    const res = await stripe(env, 'GET', `disputes?${q}`);
    for (const d of res.data ?? []) {
      disputes.all += 1;
      if (/needs_response|under_review/.test(d.status)) disputes.open += 1;
    }
    if (!res.has_more || !res.data?.length) break;
    after = res.data[res.data.length - 1].id;
  }
  const value = { windows: out, daily, otherPayments: other, truncated, refunds, disputes, at: new Date().toISOString() };
  salesCache = { key: cacheKey, at: Date.now(), value };
  return value;
}

// ---------- licenses in R2 ----------

const MAX_LIST_CALLS = 20;
const MAX_RECORD_READS = 300;

/** Counts from the R2 listing (tier/revoked/comp are in each record's metadata; older records are read). */
async function licenseStats(env) {
  const stats = { total: 0, active: 0, revoked: 0, comp: 0, byTier: { 1: 0, 2: 0, 3: 0 }, unread: 0, truncated: false, recentComps: [] };
  let cursor;
  let reads = 0;
  for (let i = 0; ; i++) {
    if (i >= MAX_LIST_CALLS) {
      stats.truncated = true;
      break;
    }
    const res = await env.SITE.list({ prefix: LICENSE_PREFIX, cursor, include: ['customMetadata'] });
    for (const o of res.objects ?? []) {
      const code = o.key.slice(LICENSE_PREFIX.length).replace(/\.json$/, '');
      let meta = o.customMetadata;
      if (!meta?.tier) {
        if (reads >= MAX_RECORD_READS) {
          stats.total += 1;
          stats.unread += 1;
          continue;
        }
        reads += 1;
        const rec = await loadRecord(env, code).catch(() => null);
        if (!rec) continue;
        meta = { tier: String(rec.tier), revoked: rec.revoked ? '1' : '0', comp: rec.comp ? '1' : '0' };
      }
      stats.total += 1;
      if (meta.revoked === '1') stats.revoked += 1;
      else {
        stats.active += 1;
        if (stats.byTier[meta.tier] !== undefined) stats.byTier[meta.tier] += 1;
      }
      if (meta.comp === '1') {
        stats.comp += 1;
        stats.recentComps.push({ code, tier: Number(meta.tier), revoked: meta.revoked === '1', uploaded: o.uploaded ? new Date(o.uploaded).toISOString() : null });
      }
    }
    if (!res.truncated || !res.cursor) break;
    cursor = res.cursor;
  }
  stats.recentComps.sort((a, b) => String(b.uploaded).localeCompare(String(a.uploaded)));
  stats.recentComps = stats.recentComps.slice(0, 30);
  return stats;
}

function licenseView(code, rec, log = []) {
  return {
    code, tier: rec.tier, tierName: TIERS[rec.tier]?.name ?? '?', maps: TIERS[rec.tier]?.maps ?? 0,
    states: (rec.states ?? []).map((s) => ({ id: s, name: STATES[s] ?? s })), revoked: Boolean(rec.revoked),
    comp: Boolean(rec.comp), note: rec.comp ? rec.note ?? '' : undefined, created: rec.created ?? null, updated: rec.updated ?? null,
    devices: (rec.devices ?? []).map((d) => ({ id: String(d.id).slice(0, 8), label: d.label ?? '', added: d.added ?? null, seen: d.seen ?? null })),
    deviceLimit: deviceLimit(rec), extraDevices: rec.extraDevices ?? 0,
    swaps30: (rec.swaps ?? []).filter((t) => Date.now() - t < 30 * 86_400_000).length, swapLimit: SWAPS_PER_30_DAYS,
    // Map downloads on this license, newest first (time, state, which phone).
    downloads: (log.length ? log : rec.downloads ?? []).slice().reverse().map((d) => {
      const phone = (rec.devices ?? []).find((x) => x.id === d.device);
      return { t: d.t, state: d.state, stateName: STATES[d.state] ?? d.state, device: String(d.device ?? '').slice(0, 8), label: phone?.label ?? '' };
    }),
  };
}

// ---------- news emails ----------

/** Emails per "Send" press: one SMTP connection, well inside Titan's limits and the Worker's time. */
const NEWS_BATCH = 40;
const NEWS_PREFIX = '.admin/news/';
/** Multi-line message text: control characters removed except new lines. */
function cleanBody(v, max) {
  need(typeof v === 'string', 'bad-text');
  const s = v.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').trim();
  need(s.length > 0 && s.length <= max, 'text-too-long');
  return s;
}

/**
 * Buyers who ticked "Send me OffgridSure news" at checkout and haven't unsubscribed. Read from
 * Stripe each time (the email lives there, with the payment), never copied into our storage.
 */
async function newsAudience(env, kind = 'news') {
  const seen = new Map(); // email -> unsubscribe key
  let after = null;
  for (let page = 0; page < 50; page++) {
    const q = new URLSearchParams({ status: 'complete', limit: '100', ...(after ? { starting_after: after } : {}) });
    const list = await stripe(env, 'GET', `checkout/sessions?${q}`);
    for (const s of list.data ?? []) {
      const email = normEmail(s.customer_details?.email);
      if (s.payment_status !== 'paid' || !email.includes('@') || seen.has(email)) continue;
      if (kind === 'news' ? s.metadata?.news === '1' : true) seen.set(email, s.metadata?.code ?? null);
    }
    if (!list.has_more || !list.data?.length) break;
    after = list.data[list.data.length - 1].id;
  }
  const out = [];
  for (const [email, code] of seen) {
    const key = await unsubKey(env, email);
    if (kind === 'news') {
      if (await env.SITE.head(key)) continue; // unsubscribed from news
    } else if (code && CODE_RE.test(code) && (await loadRecord(env, code))?.revoked) {
      continue; // refunded: no longer a customer to send service notices to
    }
    out.push({ email, key: key.slice('.unsubscribed/'.length) });
  }
  return out;
}

const mailChecks = (env) => ({ mailbox: mailReady(env), postalAddress: Boolean(env.MAIL_POSTAL_ADDRESS), from: env.SMTP_USER ?? null });

async function listCampaigns(env) {
  const listed = await env.SITE.list({ prefix: NEWS_PREFIX, limit: 50 });
  const all = await Promise.all(listed.objects.map(async (o) => (await env.SITE.get(o.key))?.json()));
  return all.filter(Boolean).sort((a, b) => (a.created < b.created ? 1 : -1))
    .map(({ sent, bounced, ...c }) => ({ ...c, sentCount: sent.length, failedCount: bounced?.length ?? 0 }));
}

// ---------- maps catalog ----------

async function catalogStatus(env) {
  return Promise.all(Object.entries(STATES).map(async ([id, name]) => {
    try {
      const obj = await env.PACKS.get(`${id}/manifest.json`);
      if (!obj) return { id, name, published: false };
      const m = await obj.json();
      const files = Array.isArray(m.files) ? m.files : [];
      const download = files.reduce((s, f) => s + (Number(f.download?.size ?? f.size) || 0), 0);
      const installed = files.reduce((s, f) => s + (Number(f.size) || 0), 0);
      return { id, name, published: true, version: typeof m.version === 'string' ? m.version : null, download, installed, files: files.length };
    } catch {
      return { id, name, published: false, error: true };
    }
  }));
}

// ---------- anonymous usage counts (site/stats.js) ----------

const STAT_EVENTS = ['visit', 'page', 'app', 'download', 'checkout', 'claim', 'restore', 'support'];
const PLAN_KEYS = ['1', '2', '3', 'free', 'unlock'];
let statsCache = { key: '', at: 0, value: null };

/** Runs one Analytics Engine SQL query (needs the Secret CF_ANALYTICS_TOKEN, Account Analytics: Read). */
async function statsQuery(env, sql) {
  const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${env.CF_ACCOUNT_ID}/analytics_engine/sql`, {
    method: 'POST', headers: { Authorization: `Bearer ${env.CF_ANALYTICS_TOKEN}` }, body: `${sql} FORMAT JSON`,
  });
  if (!res.ok) throw new Error(res.status === 401 || res.status === 403 ? 'stats-token-refused' : 'stats-unavailable');
  return (await res.json()).data ?? [];
}

const COUNTRY_NAMES = typeof Intl.DisplayNames === 'function' ? new Intl.DisplayNames(['en'], { type: 'region' }) : null;
const countryName = (c) => {
  try {
    return (c && COUNTRY_NAMES?.of(c)) || c || 'Unknown';
  } catch {
    return c || 'Unknown';
  }
};
const US_REGIONS = Object.fromEntries(Object.entries(STATES).map(([id, name]) => [id.slice(3).toUpperCase(), name]));

/**
 * Anonymous counts for the last `days` days (per day in the owner's time zone), the same span
 * before it ("vs previous period"; Analytics Engine keeps 90 days), where visits come from
 * (country, US state), device types, map downloads per plan and state, and the latest downloads.
 */
async function usageStats(env, days, tz) {
  if (!env.CF_ANALYTICS_TOKEN || !env.CF_ACCOUNT_ID) return { configured: false };
  const key = `${days}:${tz}`;
  if (statsCache.key === key && Date.now() - statsCache.at < 60_000) return statsCache.value;
  const span = Math.min(days * 2 + 1, 92);
  const T = STATS_DATASET;
  const [rows, mix, recent] = await Promise.all([
    statsQuery(env, `SELECT blob1 AS e, blob2 AS d, blob7 AS plan, blob8 AS entry, toStartOfInterval(timestamp, INTERVAL '1' HOUR) AS h,
      SUM(_sample_interval) AS n FROM ${T} WHERE timestamp > NOW() - INTERVAL '${span}' DAY GROUP BY e, d, plan, entry, h`),
    statsQuery(env, `SELECT blob1 AS e, blob3 AS c, blob4 AS r, blob5 AS dev, blob6 AS os, SUM(_sample_interval) AS n FROM ${T}
      WHERE timestamp > NOW() - INTERVAL '${days}' DAY AND (blob8 = '1' OR blob1 = 'download') GROUP BY e, c, r, dev, os`),
    statsQuery(env, `SELECT timestamp AS t, blob2 AS s, blob3 AS c, blob4 AS r, blob5 AS dev, blob6 AS os, blob7 AS plan FROM ${T}
      WHERE blob1 = 'download' ORDER BY timestamp DESC LIMIT 100`),
  ]);
  const now = Date.now();
  const localDay = (ms) => new Date(ms - tz * 60_000).toISOString().slice(0, 10);
  const dayList = Array.from({ length: days }, (_, i) => localDay(now - (days - 1 - i) * DAY));
  const first = dayList[0];
  const prevFirst = localDay(now - (2 * days - 1) * DAY);
  const index = Object.fromEntries(dayList.map((d, i) => [d, i]));
  const zero = (keys) => Object.fromEntries(keys.map((k) => [k, 0]));
  const series = Object.fromEntries(STAT_EVENTS.map((e) => [e, Array(days).fill(0)]));
  const totals = zero(STAT_EVENTS);
  const previous = zero(STAT_EVENTS);
  const byPlan = zero(PLAN_KEYS);
  const planSeries = Object.fromEntries(PLAN_KEYS.map((k) => [k, Array(days).fill(0)]));
  const pages = {};
  const states = {};
  const add = (m, k, n) => { m[k] = (m[k] ?? 0) + n; };
  for (const r of rows) {
    const n = Number(r.n) || 0;
    const at = Date.parse(`${String(r.h).replace(' ', 'T')}Z`);
    if (!Number.isFinite(at)) continue;
    const day = localDay(at);
    const events = [r.e, ...((r.e === 'page' || r.e === 'app') && r.entry === '1' ? ['visit'] : [])].filter((e) => STAT_EVENTS.includes(e));
    for (const e of events) {
      if (day in index) {
        series[e][index[day]] += n;
        totals[e] += n;
      } else if (day >= prevFirst && day < first) {
        previous[e] += n;
      }
    }
    if (!(day in index)) continue;
    if (r.e === 'page') add(pages, r.d, n);
    if (r.e === 'download') {
      add(states, r.d, n);
      if (PLAN_KEYS.includes(r.plan)) {
        byPlan[r.plan] += n;
        planSeries[r.plan][index[day]] += n;
      }
    }
  }
  const visitsFrom = { countries: {}, usStates: {}, devices: {}, os: {} };
  const downloadsFrom = { countries: {}, usStates: {}, devices: {} };
  for (const r of mix) {
    const n = Number(r.n) || 0;
    const target = r.e === 'download' ? downloadsFrom : visitsFrom;
    add(target.countries, r.c || '', n);
    if (r.c === 'US' && r.r) add(target.usStates, r.r, n);
    add(target.devices, r.dev || 'desktop', n);
    if (target.os) add(target.os, r.os || 'Other', n);
  }
  const top = (m, label, limit = 12) => Object.entries(m).sort((a, b) => b[1] - a[1]).slice(0, limit).map(([k, n]) => ({ key: k, label: label(k), n }));
  const asList = (g) => ({
    countries: top(g.countries, countryName),
    usStates: top(g.usStates, (k) => US_REGIONS[k] ?? k),
    devices: top(g.devices, (k) => k[0].toUpperCase() + k.slice(1)),
    ...(g.os ? { os: top(g.os, (k) => k) } : {}),
  });
  const value = {
    configured: true, days: dayList, series, totals, previous, previousComplete: 2 * days <= 90,
    pages: top(pages, (k) => k), states: top(states, (k) => STATES[k] ?? k),
    byPlan, planSeries, visitsFrom: asList(visitsFrom), downloadsFrom: asList(downloadsFrom),
    recentDownloads: recent.map((r) => ({
      t: `${String(r.t).replace(' ', 'T')}Z`, state: r.s, stateName: STATES[r.s] ?? r.s, plan: r.plan || '',
      where: r.c === 'US' && r.r ? `${US_REGIONS[r.r] ?? r.r}, US` : countryName(r.c), device: r.dev, os: r.os,
    })),
    at: new Date().toISOString(),
  };
  statsCache = { key, at: Date.now(), value };
  return value;
}

/**
 * The last 30 minutes, minute by minute: page views and visits, where people are right now
 * (last 5 minutes) and the latest events. Analytics Engine shows new events within about a minute.
 */
async function liveStats(env) {
  if (!env.CF_ANALYTICS_TOKEN || !env.CF_ACCOUNT_ID) return { configured: false };
  const T = STATS_DATASET;
  const [perMinute, where, feed] = await Promise.all([
    statsQuery(env, `SELECT toStartOfInterval(timestamp, INTERVAL '1' MINUTE) AS m, blob1 AS e, blob8 AS entry, SUM(_sample_interval) AS n FROM ${T}
      WHERE timestamp > NOW() - INTERVAL '31' MINUTE GROUP BY m, e, entry`),
    statsQuery(env, `SELECT blob3 AS c, blob4 AS r, blob5 AS dev, SUM(_sample_interval) AS n FROM ${T}
      WHERE timestamp > NOW() - INTERVAL '5' MINUTE AND blob1 IN ('page', 'app') GROUP BY c, r, dev`),
    statsQuery(env, `SELECT timestamp AS t, blob1 AS e, blob2 AS d, blob3 AS c, blob4 AS r, blob5 AS dev, blob6 AS os FROM ${T}
      WHERE timestamp > NOW() - INTERVAL '30' MINUTE ORDER BY timestamp DESC LIMIT 30`),
  ]);
  const toMs = (v) => Date.parse(`${String(v).replace(' ', 'T')}Z`);
  const nowMin = Math.floor(Date.now() / 60_000) * 60_000;
  const minutes = Array.from({ length: 30 }, (_, i) => new Date(nowMin - (29 - i) * 60_000).toISOString());
  const index = Object.fromEntries(minutes.map((m, i) => [m, i]));
  const views = Array(30).fill(0);
  const visits = Array(30).fill(0);
  const actions = Array(30).fill(0);
  for (const r of perMinute) {
    const ms = toMs(r.m);
    const i = Number.isFinite(ms) ? index[new Date(ms).toISOString()] : undefined;
    if (i === undefined) continue;
    const n = Number(r.n) || 0;
    if (r.e === 'page' || r.e === 'app') {
      views[i] += n;
      if (r.entry === '1') visits[i] += n;
    } else {
      actions[i] += n;
    }
  }
  const sum = (a, from) => a.slice(from).reduce((x, y) => x + y, 0);
  const places = {};
  const devices = {};
  for (const r of where) {
    const n = Number(r.n) || 0;
    const place = r.c === 'US' && r.r ? `${US_REGIONS[r.r] ?? r.r}, US` : countryName(r.c);
    places[place] = (places[place] ?? 0) + n;
    devices[r.dev || 'desktop'] = (devices[r.dev || 'desktop'] ?? 0) + n;
  }
  const top = (m) => Object.entries(m).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, n]) => ({ key: k, label: k[0].toUpperCase() + k.slice(1), n }));
  return {
    configured: true, minutes, views, visits, actions,
    now: { views: sum(views, 25), visits: sum(visits, 25), actions: sum(actions, 25) },
    last30: { views: sum(views, 0), visits: sum(visits, 0) },
    places: top(places), devices: top(devices),
    feed: feed.filter((r) => Number.isFinite(toMs(r.t))).map((r) => ({
      t: new Date(toMs(r.t)).toISOString(), event: r.e, detail: r.e === 'download' ? (STATES[r.d] ?? r.d) : r.d,
      where: r.c === 'US' && r.r ? `${US_REGIONS[r.r] ?? r.r}, US` : countryName(r.c), device: r.dev, os: r.os,
    })),
    at: new Date().toISOString(),
  };
}

// ---------- support tickets (created by site/support.js) ----------

const TICKET_PREFIX = '.support/tickets/';
const TICKET_RE = /^T-\d{8}-[A-HJKMNP-Z2-9]{4}$/;
export const TICKET_STATUSES = ['new', 'open', 'waiting', 'resolved', 'closed'];
const ISSUES = {
  download: ['Map won’t download', 'La carte ne se télécharge pas'],
  restore: ['Restore code doesn’t work', 'Le code de restauration ne fonctionne pas'],
  payment: ['Paid but no maps / payment problem', 'Paiement sans cartes / problème de paiement'],
  phones: ['Moving to a new phone / too many phones', 'Nouveau téléphone / trop de téléphones'],
  search: ['Can’t find an address', 'Adresse introuvable'],
  gps: ['My location is wrong', 'Ma position est fausse'],
  route: ['Directions problem', 'Problème d’itinéraire'],
  offline: ['App doesn’t work offline', 'L’app ne fonctionne pas hors ligne'],
  other: ['Other', 'Autre'],
};
const issueLabel = (t, lang = 'en') => (t.issue === 'other' && t.issueOther ? t.issueOther : (ISSUES[t.issue] ?? ISSUES.other)[lang === 'fr' ? 1 : 0]);

async function listTickets(env) {
  const out = [];
  let cursor;
  for (let i = 0; i < 10; i++) {
    const res = await env.SITE.list({ prefix: TICKET_PREFIX, cursor, include: ['customMetadata'] });
    for (const o of res.objects ?? []) {
      const id = o.key.slice(TICKET_PREFIX.length).replace(/\.json$/, '');
      const m = o.customMetadata ?? {};
      out.push({ id, status: m.status ?? 'new', created: m.created ?? o.uploaded?.toISOString?.() ?? null, issue: m.issue ?? 'other', email: m.email ?? '' });
    }
    if (!res.truncated) break;
    cursor = res.cursor;
  }
  out.sort((a, b) => String(b.created).localeCompare(String(a.created)));
  return out;
}

async function loadTicketWithEtag(env, id) {
  need(TICKET_RE.test(String(id ?? '')), 'bad-id');
  const obj = await env.SITE.get(`${TICKET_PREFIX}${id}.json`);
  need(obj, 'unknown-ticket');
  return { ticket: await obj.json(), etag: obj.etag };
}
const loadTicket = async (env, id) => (await loadTicketWithEtag(env, id)).ticket;

/** Resolves null when `onlyIf` doesn't match (someone saved the ticket in between). */
const saveTicket = (env, t, onlyIf) => env.SITE.put(`${TICKET_PREFIX}${t.id}.json`, JSON.stringify(t), {
  httpMetadata: { contentType: 'application/json' },
  customMetadata: { status: t.status, created: t.created, issue: t.issue, email: t.email },
  ...(onlyIf ? { onlyIf } : {}),
});

/** The "your issue is solved" email, in the language the customer wrote in. */
export function resolvedEmail(t) {
  const fr = t.lang === 'fr';
  const subject = fr ? `Votre demande OffgridSure ${t.id} est résolue` : `Your OffgridSure request ${t.id} is resolved`;
  const text = fr
    ? `Bonjour,\n\nBonne nouvelle : le problème que vous avez signalé au support OffgridSure (« ${issueLabel(t, 'fr')} », demande ${t.id}) est résolu.\n\n`
      + 'Ouvrez l’app et réessayez. Si le problème persiste ou si autre chose ne va pas, n’hésitez pas à nous contacter : répondez simplement à cet e-mail ou utilisez « Contacter le support » dans l’app.\n\n'
      + 'Merci d’utiliser OffgridSure.\nL’équipe OffgridSure\n\n--\nOffgridSure, Tiblogics, une division de Tilo Group LLC.\n'
    : `Hello,\n\nGood news: the issue you reported to OffgridSure support ("${issueLabel(t, 'en')}", request ${t.id}) has been solved.\n\n`
      + 'Please open the app and try again. If the problem persists or anything else comes up, don’t hesitate to contact us: just reply to this email or use Contact support in the app.\n\n'
      + 'Thank you for using OffgridSure.\nThe OffgridSure team\n\n--\nOffgridSure, Tiblogics, a division of Tilo Group LLC.\n';
  return { subject, text };
}

// ---------- API ----------

async function api(request, env, url, email) {
  const path = url.pathname.slice(API_BASE.length);
  const isWrite = request.method === 'POST';
  if (request.method !== 'GET' && request.method !== 'POST') return fail('method-not-allowed', 405);
  if (overLimit(email, 'all', REQUESTS_PER_MIN)) return fail('rate-limited', 429);
  if (isWrite && overLimit(email, 'write', WRITES_PER_MIN)) return fail('rate-limited', 429);

  if (request.method === 'GET') {
    switch (path) {
      case 'me':
        return json({ email });
      case 'dashboard': {
        const tz = Number(url.searchParams.get('tz') ?? 0);
        need(Number.isInteger(tz) && Math.abs(tz) <= 14 * 60, 'bad-tz');
        const cfg = await readConfig(env);
        const [sales, licenses] = await Promise.all([
          env.STRIPE_SECRET_KEY ? salesSummary(env, tz).catch(() => ({ error: 'stripe-unavailable' })) : { error: 'stripe-not-configured' },
          licenseStats(env),
        ]);
        return json({
          sales, licenses, setup: setupChecks(env),
          payments: { effective: paymentsOn(env, cfg) ? 'on' : 'off', override: cfg.payments ?? null, env: env.PAYMENTS === 'on' ? 'on' : 'off' },
          unlocks: activeUnlocks(cfg).length,
        });
      }
      case 'license': {
        const q = String(url.searchParams.get('q') ?? '').trim();
        let code;
        let payment = null;
        if (/^pi_[A-Za-z0-9]{8,100}$/.test(q)) {
          need(env.STRIPE_SECRET_KEY, 'stripe-not-configured');
          const pi = await stripe(env, 'GET', `payment_intents/${q}`);
          code = parseCode(pi.metadata?.code);
          payment = {
            id: pi.id, status: pi.status, amount: pi.amount_received || pi.amount, currency: pi.currency,
            created: new Date(pi.created * 1000).toISOString(), tier: Number(pi.metadata?.tier) || null, url: dashboardUrl(pi),
          };
        } else {
          code = parseCode(q);
        }
        const rec = await loadRecord(env, code);
        if (!payment) payment = await findPayment(env, code).catch(() => ({ error: 'stripe-unavailable' }));
        if (!rec && !payment) return fail('unknown-code', 404);
        return json({ license: rec ? licenseView(code, rec, await loadDownloads(env, code)) : null, code, payment });
      }
      case 'licenses':
        return json(await licenseStats(env));
      case 'catalog':
        return json({ states: await catalogStatus(env) });
      case 'config': {
        const cfg = await readConfig(env);
        return json({
          payments: { effective: paymentsOn(env, cfg) ? 'on' : 'off', override: cfg.payments ?? null, env: env.PAYMENTS === 'on' ? 'on' : 'off' },
          setup: setupChecks(env),
          unlocks: activeUnlocks(cfg),
          announcement: cfg.announcement ?? null,
          states: Object.entries(STATES).map(([id, name]) => ({ id, name })),
        });
      }
      case 'audit':
        return json({ entries: await readAudit(env) });
      case 'analytics': {
        const days = Number(url.searchParams.get('days') ?? 30);
        const tz = Number(url.searchParams.get('tz') ?? 0);
        need([7, 30, 90].includes(days), 'bad-days');
        need(Number.isInteger(tz) && Math.abs(tz) <= 14 * 60, 'bad-tz');
        const [usage, sales] = await Promise.all([
          usageStats(env, days, tz).catch((e) => ({ configured: true, error: e.message === 'stats-token-refused' ? e.message : 'stats-unavailable' })),
          env.STRIPE_SECRET_KEY ? salesSummary(env, tz).catch(() => ({ error: 'stripe-unavailable' })) : { error: 'stripe-not-configured' },
        ]);
        return json({ usage, sales: sales.error ? sales : { daily: sales.daily, windows: sales.windows, at: sales.at } });
      }
      case 'live':
        return json(await liveStats(env).catch((e) => ({ configured: true, error: e.message === 'stats-token-refused' ? e.message : 'stats-unavailable' })));
      case 'tickets':
        return json({ tickets: await listTickets(env), statuses: TICKET_STATUSES, mail: mailReady(env) });
      case 'ticket':
        return json({ ticket: await loadTicket(env, url.searchParams.get('id')), mail: mailReady(env) });
      case 'news': {
        const checks = mailChecks(env);
        const count = (kind) => (env.STRIPE_SECRET_KEY ? newsAudience(env, kind).then((a) => a.length, () => null) : null);
        const [audience, buyers] = await Promise.all([count('news'), count('service')]);
        return json({ checks, audience, buyers, campaigns: await listCampaigns(env) });
      }
      default:
        return fail('not-found', 404);
    }
  }

  const body = await readBody(request);
  switch (path) {
    case 'license/update': {
      const code = parseCode(body.code);
      // Load with its ETag: a customer restoring on a phone meanwhile must not be overwritten.
      const stored = await env.SITE.get(recordKey(code));
      let rec = stored ? await stored.json() : null;
      if (!rec) {
        // Paid but never claimed on a phone: start from the Stripe payment, as /api/restore would.
        const pi = await findPayment(env, code).catch(() => null);
        if (pi?.status !== 'succeeded' || !TIERS[pi.tier]) return fail('unknown-code', 404);
        rec = { tier: pi.tier, states: [], revoked: false };
      }
      const before = { tier: rec.tier, states: [...(rec.states ?? [])], revoked: Boolean(rec.revoked), extraDevices: rec.extraDevices ?? 0, devices: (rec.devices ?? []).length };
      const next = { ...rec, states: [...(rec.states ?? [])] };
      if (body.revoked !== undefined) {
        need(typeof body.revoked === 'boolean', 'bad-revoked');
        next.revoked = body.revoked;
      }
      if (body.tier !== undefined) next.tier = parseTier(body.tier);
      if (body.states !== undefined) {
        need(Array.isArray(body.states) && body.states.length <= 60, 'bad-states');
        next.states = [...new Set(body.states.map(parseState))];
      }
      if (body.extraDevices !== undefined) {
        need(Number.isInteger(body.extraDevices) && body.extraDevices >= 0 && body.extraDevices <= 20, 'bad-extra-devices');
        next.extraDevices = body.extraDevices;
      }
      // Lost/replaced phones: clears every phone on the code and the swap counter; the next restore claims a fresh slot.
      if (body.resetDevices === true) {
        next.devices = [];
        next.swaps = [];
      }
      const { maps } = TIERS[next.tier];
      if (maps !== 'all') need(next.states.length <= maps, 'too-many-states');
      const reason = cleanText(body.reason, 200);
      next.updated = new Date().toISOString();
      const changes = {};
      if (next.tier !== before.tier) changes.tier = [before.tier, next.tier];
      if (next.revoked !== before.revoked) changes.revoked = [before.revoked, next.revoked];
      if (next.states.join() !== before.states.join()) changes.states = [before.states, next.states];
      if ((next.extraDevices ?? 0) !== before.extraDevices) changes.extraDevices = [before.extraDevices, next.extraDevices];
      if (body.resetDevices === true && (before.devices || (rec.swaps ?? []).length)) changes.devicesReset = before.devices;
      if (!Object.keys(changes).length) return json({ license: licenseView(code, rec, await loadDownloads(env, code)), unchanged: true });
      const saved = await saveRecord(env, code, next, stored ? { etagMatches: stored.etag } : undefined);
      if (!saved) return fail('changed-meanwhile', 409);
      await audit(env, email, 'license.update', code, { ...changes, ...(reason ? { reason } : {}) });
      return json({ license: licenseView(code, next, await loadDownloads(env, code)) });
    }
    case 'ticket/update': {
      const { ticket: t, etag } = await loadTicketWithEtag(env, body.id);
      const to = body.status === undefined ? t.status : String(body.status);
      need(TICKET_STATUSES.includes(to), 'bad-status');
      const note = typeof body.note === 'string' && body.note.trim() ? cleanBody(body.note, 2000) : '';
      if (to === t.status && !note) return json({ ticket: t, unchanged: true });
      const now = new Date().toISOString();
      const from = t.status;
      t.history = Array.isArray(t.history) ? t.history : [];
      if (to !== from) t.history.push({ t: now, by: email, action: 'status', from, to });
      if (note) t.history.push({ t: now, by: email, action: 'note', note });
      t.status = to;
      t.updated = now;
      // Resolved: tell the customer (once per resolve), in their language, unless the owner unticked it.
      let mailed = null;
      // Save first, only if nobody changed the ticket since it was read: a second tab or a retry
      // gets 409 instead of sending the customer a second email.
      if (!(await saveTicket(env, t, { etagMatches: etag }))) return fail('changed-meanwhile', 409);
      if (to === 'resolved' && from !== 'resolved' && body.notify !== false) {
        if (!mailReady(env)) {
          mailed = 'mail-not-configured';
        } else {
          const m = resolvedEmail(t);
          try {
            const [r] = await sendMail(env, [{ to: t.email, data: buildPlain(env, { to: t.email, subject: m.subject, text: m.text }) }]);
            mailed = r?.ok ? 'sent' : 'send-failed';
          } catch {
            mailed = 'send-failed';
          }
          if (mailed === 'sent') {
            t.resolvedEmailSent = now;
            t.history.push({ t: now, by: email, action: 'emailed', note: 'Resolved email sent to the customer' });
            await saveTicket(env, t);
          }
        }
      }
      await audit(env, email, 'ticket.update', t.id, { ...(to !== from ? { status: [from, to] } : {}), ...(note ? { note: true } : {}), ...(mailed ? { mailed } : {}) });
      return json({ ticket: t, mailed });
    }
    case 'ticket/delete': {
      const t = await loadTicket(env, body.id);
      await env.SITE.delete(`${TICKET_PREFIX}${t.id}.json`);
      await audit(env, email, 'ticket.delete', t.id, {});
      return json({ deleted: t.id });
    }
    case 'news/test': {
      need(mailReady(env), 'mail-not-configured');
      const subject = cleanText(body.subject, 150);
      need(subject, 'bad-subject');
      const text = cleanBody(body.body, 6000);
      const kind = body.kind === 'service' ? 'service' : 'news';
      const [r] = await sendMail(env, [{ to: email, data: await buildNews(env, email, `[Test] ${subject}`, text, kind) }]);
      if (!r.ok) return fail('send-failed', 502);
      return json({ sentTo: email });
    }
    case 'news/send': {
      need(mailReady(env), 'mail-not-configured');
      need(env.STRIPE_SECRET_KEY, 'stripe-not-configured');
      const ID_RE = /^[a-z0-9-]{8,40}$/;
      const campaignKey = (id) => `${NEWS_PREFIX}${id}.json`;
      // The page picks the id of a new campaign, so a retried first press continues it instead of
      // starting a second campaign to the same people.
      const id = body.id ?? body.newId;
      if (id !== undefined) need(ID_RE.test(String(id)), 'bad-id');
      let obj = id ? await env.SITE.get(campaignKey(id)) : null;
      let c = obj ? await obj.json() : null;
      if (body.id) need(c, 'unknown-campaign');
      if (!c) {
        const subject = cleanText(body.subject, 150);
        need(subject, 'bad-subject');
        const kind = body.kind === 'service' ? 'service' : 'news';
        c = { id: id ?? crypto.randomUUID(), kind, subject, body: cleanBody(body.body, 6000), created: new Date().toISOString(), by: email, sent: [], bounced: [], done: false };
        await audit(env, email, 'news.create', c.id, { subject, kind });
      }
      // Lease: only one press sends a campaign at a time (two tabs, a double click, a retry).
      const now = Date.now();
      if (c.sending && now - Date.parse(c.sending) < 5 * 60_000) return fail('already-sending', 409);
      c.sending = new Date(now).toISOString();
      const leased = await env.SITE.put(campaignKey(c.id), JSON.stringify(c), {
        httpMetadata: { contentType: 'application/json' },
        ...(obj ? { onlyIf: { etagMatches: obj.etag } } : {}),
      });
      if (!leased) return fail('already-sending', 409);
      const release = async () => {
        delete c.sending;
        c.updated = new Date().toISOString();
        await env.SITE.put(campaignKey(c.id), JSON.stringify(c), { httpMetadata: { contentType: 'application/json' } });
      };
      const record = (batch, results) => batch.forEach((a, i) => {
        const r = results?.[i];
        if (r?.ok) c.sent.push(a.key);
        else if (r?.permanent) c.bounced.push(a.key); // refused for good (5xx): don't retry; 4xx stays pending
      });
      const kind = c.kind ?? 'news';
      if (kind === 'news') need(env.MAIL_POSTAL_ADDRESS, 'postal-address-missing'); // required in marketing email (CAN-SPAM)
      // Recomputed each batch: someone who unsubscribed meanwhile is skipped; nobody gets it twice.
      const audience = await newsAudience(env, kind);
      const pending = (a) => !c.sent.includes(a.key) && !c.bounced.includes(a.key);
      const batch = audience.filter(pending).slice(0, NEWS_BATCH);
      if (batch.length) {
        const msgs = await Promise.all(batch.map(async (a) => ({ to: a.email, data: await buildNews(env, a.email, c.subject, c.body, kind) })));
        let results;
        try {
          results = await sendMail(env, msgs);
        } catch (err) {
          // Login refused or connection lost: keep who already got it, the next press does the rest.
          record(batch, err.results);
          await release();
          return fail('send-failed', 502);
        }
        record(batch, results);
      }
      const remaining = audience.filter(pending).length;
      c.done = remaining === 0;
      await release();
      await audit(env, email, 'news.send', c.id, { sent: c.sent.length, remaining });
      return json({ id: c.id, sent: c.sent.length, remaining, failed: c.bounced.length, done: c.done });
    }
    case 'comp': {
      const tier = parseTier(body.tier);
      const note = cleanText(body.note, 200);
      const count = body.count === undefined ? 1 : Number(body.count);
      need(Number.isInteger(count) && count >= 1 && count <= 25, 'bad-count');
      const codes = [];
      while (codes.length < count) {
        const code = newCode();
        if (await loadRecord(env, code)) continue; // astronomically unlikely, but never overwrite a buyer
        await saveRecord(env, code, { tier, states: [], revoked: false, comp: true, note, created: new Date().toISOString() });
        codes.push(code);
      }
      await audit(env, email, 'comp.create', codes.join(','), { tier, count, ...(note ? { note } : {}) });
      return json({ codes, tier, tierName: TIERS[tier].name });
    }
    case 'disaster': {
      const state = parseState(body.state);
      const cfg = await readConfig(env);
      const unlocks = { ...(cfg.disasterUnlock ?? {}) };
      const notes = { ...(cfg.disasterNotes ?? {}) };
      // Drop long-expired entries so the config stays small.
      for (const [s, until] of Object.entries(unlocks)) {
        if (!(Date.parse(until) > Date.now() - 90 * DAY)) {
          delete unlocks[s];
          delete notes[s];
        }
      }
      if (body.end === true) {
        if (!unlocks[state]) return fail('not-unlocked', 404);
        unlocks[state] = new Date().toISOString();
        await writeConfig(env, { ...cfg, disasterUnlock: unlocks, disasterNotes: notes });
        await audit(env, email, 'disaster.end', state);
      } else {
        const days = body.days === undefined ? 30 : Number(body.days);
        need(Number.isInteger(days) && days >= 1 && days <= 90, 'bad-days');
        const note = cleanText(body.note, 120);
        const until = new Date(Date.now() + days * DAY).toISOString();
        unlocks[state] = until;
        if (note) notes[state] = note;
        else delete notes[state];
        await writeConfig(env, { ...cfg, disasterUnlock: unlocks, disasterNotes: notes });
        await audit(env, email, 'disaster.unlock', state, { days, until, ...(note ? { note } : {}) });
      }
      return json({ unlocks: activeUnlocks({ disasterUnlock: unlocks, disasterNotes: notes }) });
    }
    case 'payments': {
      const value = body.value;
      need(value === 'on' || value === 'off' || value === 'default', 'bad-value');
      if (value === 'on') {
        need(body.confirm === 'ON', 'confirm-required');
        const s = setupChecks(env);
        const missing = Object.entries({ STRIPE_SECRET_KEY: s.stripeKey, LICENSE_SECRET: s.licenseSecret, STRIPE_WEBHOOK_SECRET: s.webhookSecret, PRICE_TIER1_3: s.prices })
          .filter(([, ok]) => !ok).map(([k]) => k);
        if (missing.length) return fail('not-ready', 409, { missing });
      }
      const cfg = await readConfig(env);
      const before = cfg.payments ?? null;
      const next = { ...cfg };
      if (value === 'default') delete next.payments;
      else next.payments = value;
      await writeConfig(env, next);
      await audit(env, email, 'payments.set', 'payments', { from: before, to: value === 'default' ? null : value });
      return json({ payments: { effective: paymentsOn(env, next) ? 'on' : 'off', override: next.payments ?? null, env: env.PAYMENTS === 'on' ? 'on' : 'off' } });
    }
    case 'announcement': {
      const cfg = await readConfig(env);
      const next = { ...cfg };
      if (body.clear === true) {
        delete next.announcement;
        await writeConfig(env, next);
        await audit(env, email, 'announcement.clear', 'announcement');
        return json({ announcement: null });
      }
      const en = cleanText(body.en, 280);
      const fr = cleanText(body.fr, 280);
      need(en || fr, 'empty-message');
      const level = body.level === 'warning' ? 'warning' : 'info';
      next.announcement = { en, fr, level, updatedAt: new Date().toISOString() };
      await writeConfig(env, next);
      await audit(env, email, 'announcement.set', 'announcement', { en, fr, level });
      return json({ announcement: next.announcement });
    }
    default:
      return fail('not-found', 404);
  }
}

/** True for any path that could be meant as the admin (so look-alikes like //admin never fall through to static files). */
export function isAdminPath(pathname) {
  let p = pathname;
  try {
    p = decodeURIComponent(pathname);
  } catch { /* keep raw */ }
  return /^\/+admin/i.test(p);
}

/** Entry point from worker.js for every isAdminPath() request on offgridsure.com. */
export async function handleAdmin(request, env, url) {
  // Fail closed: without the Access settings the admin does not exist.
  if (!env.ACCESS_AUD || !teamDomain(env.ACCESS_TEAM) || !allowedEmails(env).length) return notFound();
  if (url.protocol !== 'https:' || url.port || !adminHosts(env).includes(url.hostname)) return notFound();
  let email;
  try {
    email = await verifyAccess(env, request.headers.get('Cf-Access-Jwt-Assertion'));
  } catch {
    return new Response('Login service unavailable', { status: 503, headers: { ...BASE_HEADERS, 'Content-Type': 'text/plain; charset=utf-8' } });
  }
  if (!email) return forbidden();

  const page = PAGES[url.pathname];
  if (page) {
    if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Method not allowed', { status: 405, headers: { ...BASE_HEADERS, Allow: 'GET, HEAD' } });
    return new Response(request.method === 'HEAD' ? null : page[0], {
      headers: { ...BASE_HEADERS, 'Content-Type': page[1], 'Content-Security-Policy': PAGE_CSP },
    });
  }
  if (!url.pathname.startsWith(API_BASE)) return notFound();
  if (!csrfOk(request, url)) return fail('forbidden', 403);
  try {
    return await api(request, env, url, email);
  } catch (e) {
    if (e instanceof BadInput) return fail(e.message, 400);
    return fail('server-error', 500); // no details: never echo Stripe errors or secrets
  }
}
