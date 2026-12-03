/**
 * Paid maps: Stripe checkout, licenses and protected map downloads.
 *
 * Privacy: no accounts, no cookies. Card details and the buyer's email stay on Stripe.
 * What we keep, per purchase, in R2 (dot-folders are never served by the website):
 *   `.licenses/<restore code>.json`  { tier, states, revoked, devices: [{ id, label, added, seen }], swaps }
 *     device ids are random per app install, labels are like "iPhone · Safari"; no location.
 *   `.downloads/<restore code>.json` the last 50 map download starts { t, state, device }, for support.
 * Stripe links a restore code to the buyer's email, so these are per-buyer: kept to the minimum above.
 *
 *   POST /api/checkout  { tier }            -> { url }   Stripe Checkout page
 *   POST /api/license   { session }         -> { token } after Stripe sends the buyer back
 *   POST /api/restore   { code }            -> { token } on a new phone, from the restore code
 *   POST /api/assign    { token, state }    -> { token } picks a state on a 1- or 5-map plan
 *   POST /api/webhook   (Stripe)                         refunds/disputes revoke the license
 *   GET  /api/announcement                  -> { en, fr, level } owner's banner (or {}), public
 *   GET  /packs/<state>/<file>                           map files; license checked when payments are on
 *
 * Settings (site/wrangler.jsonc vars): PAYMENTS ("on"/"off"), PRICE_TIER1..3 (Stripe price ids).
 * The owner's admin (site/admin.js) can override PAYMENTS and add disaster unlocks (free downloads
 * of a state until a date) and an announcement, all in R2 `.admin/config.json`.
 * Secrets (Cloudflare dashboard, never in code): STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET, LICENSE_SECRET.
 */
import { markPlan } from './stats.js';
import { checkUnsubscribe, unsubKey } from './mail.js';
import { handleSupport } from './support.js';

/** Maps per plan; 'all' = every state. Keep in step with app/src/lib/billing.ts. */
export const TIERS = { 1: { name: 'One state', maps: 1 }, 2: { name: '5 states', maps: 5 }, 3: { name: 'All US states', maps: 'all' } };
const SITE = 'https://offgridsure.com';
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no 0/O, 1/I/L
export const CODE_RE = /^[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}$/;
export const STATE_RE = /^us-[a-z]{2}$/;
const SESSION_RE = /^cs_(test|live)_[A-Za-z0-9]{10,200}$/;

const json = (body, status = 200, extra = {}) => new Response(JSON.stringify(body), {
  status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...extra },
});
const fail = (error, status) => json({ error }, status);

// ---------- helpers ----------

const enc = new TextEncoder();
const b64url = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromB64url = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

async function hmacKey(secret) {
  return crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}

export function newCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  const chars = [...bytes].map((b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('');
  return `${chars.slice(0, 4)}-${chars.slice(4, 8)}-${chars.slice(8)}`;
}

/** License = base64url(payload) "." base64url(HMAC). The phone reads the payload; we check the HMAC. */
async function sign(env, payload) {
  const body = b64url(enc.encode(JSON.stringify(payload)));
  const sig = await crypto.subtle.sign('HMAC', await hmacKey(env.LICENSE_SECRET), enc.encode(body));
  return `${body}.${b64url(sig)}`;
}

async function verify(env, token) {
  if (typeof token !== 'string' || token.length > 2000) return null;
  const [body, sig] = token.split('.');
  if (!body || !sig) return null;
  try {
    const ok = await crypto.subtle.verify('HMAC', await hmacKey(env.LICENSE_SECRET), fromB64url(sig), enc.encode(body));
    if (!ok) return null;
    const p = JSON.parse(new TextDecoder().decode(fromB64url(body)));
    return CODE_RE.test(p.code) && TIERS[p.tier] ? p : null;
  } catch {
    return null;
  }
}

export async function stripe(env, method, path, params) {
  const res = await fetch(`https://api.stripe.com/v1/${path}`, {
    method,
    headers: { Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: params ? new URLSearchParams(params) : undefined,
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data?.error?.message ?? `stripe ${res.status}`);
  return data;
}

export const recordKey = (code) => `.licenses/${code}.json`;
/** The last map downloads on a license (time, state, phone), stored apart from the record. */
export const downloadsKey = (code) => `.downloads/${code}.json`;
export async function loadDownloads(env, code) {
  try {
    const list = await (await env.SITE.get(downloadsKey(code)))?.json();
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}
export async function loadRecord(env, code) {
  const obj = await env.SITE.get(recordKey(code));
  return obj ? obj.json() : null;
}
/** The tier/revoked/comp flags are copied into R2 metadata so the admin can count licenses from a listing. */
/** With `onlyIf`, resolves null when the record changed since it was read (R2 conditional put). */
export const saveRecord = (env, code, rec, onlyIf) => env.SITE.put(recordKey(code), JSON.stringify(rec), {
  httpMetadata: { contentType: 'application/json' },
  customMetadata: { tier: String(rec.tier), revoked: rec.revoked ? '1' : '0', comp: rec.comp ? '1' : '0' },
  ...(onlyIf ? { onlyIf } : {}),
});

/** Owner settings written by the admin; cached ~60 s per Worker instance. Never throws. */
export const CONFIG_KEY = '.admin/config.json';
const CONFIG_TTL = 60_000;
let configCache = { at: 0, value: {} };
export async function loadConfig(env) {
  if (Date.now() - configCache.at < CONFIG_TTL) return configCache.value;
  try {
    const obj = await env.SITE.get(CONFIG_KEY);
    const value = obj ? await obj.json() : {};
    configCache = { at: Date.now(), value: value && typeof value === 'object' ? value : {} };
  } catch {
    configCache = { at: Date.now() - CONFIG_TTL + 5_000, value: configCache.value }; // keep the last good copy, retry soon
  }
  return configCache.value;
}
/** Called by the admin after it writes the config, so this instance sees the change at once. */
export function setConfigCache(value) {
  configCache = { at: Date.now(), value };
}
/** The admin's switch wins over the PAYMENTS var. */
export const paymentsOn = (env, cfg) => (cfg.payments === 'on' || cfg.payments === 'off' ? cfg.payments : env.PAYMENTS) === 'on';
/** A declared-disaster state downloads free for everyone until its expiry (SPEC: disasterUnlock). */
export const disasterUnlocked = (cfg, state) => {
  const until = Date.parse(cfg.disasterUnlock?.[state] ?? '');
  return Number.isFinite(until) && until > Date.now();
};

/** The license for a paid purchase, creating its record on first use. */
/** Phones one purchase can use at the same time, by plan; self-service swaps allowed per 30 days. */
export const DEVICES = { 1: 1, 2: 5, 3: 10 };
export const SWAPS_PER_30_DAYS = 3;
/** Map downloads remembered per license (admin support view). */
const DOWNLOAD_LOG = 50;
const DAY = 86_400_000;
const DEVICE_RE = /^[a-f0-9]{32}$/;
/** An unlock key lasts this long; the app refreshes it before downloading (maps on the phone never expire). */
const TOKEN_DAYS = 14;

/**
 * Whether a token may still download for its phone: the phone is on the license, the token is the
 * phone's current generation (an older copy was overtaken) and not expired. Tokens from before
 * generations existed carry none and pass until their phone first refreshes.
 */
function tokenProblem(rec, lic, now = Date.now()) {
  const dev = rec.devices?.find((d) => d.id === lic.device);
  if (!dev) return 'device-removed';
  if (dev.gen !== undefined && (lic.gen ?? 0) !== dev.gen) return 'device-removed';
  if (lic.exp !== undefined && now / 1000 > lic.exp) return 'license-expired';
  return null;
}
/** "iPhone · Safari": a coarse label so the buyer can tell their phones apart; nothing identifying. */
const cleanLabel = (s) => String(s ?? '').replace(/[^\w .·()-]/g, '').slice(0, 40) || 'Phone';
export const deviceLimit = (rec) => DEVICES[rec.tier] + (rec.extraDevices ?? 0);

/**
 * The license for a paid purchase on one phone, creating its record on first use.
 * A purchase works on up to deviceLimit() phones at once. A reinstalled app is a new phone:
 * when all slots are taken the buyer picks one to replace (`replace`), at most
 * SWAPS_PER_30_DAYS times per 30 days, so a shared code keeps kicking the other phone out.
 */
async function issue(env, code, tier, device) {
  if (!DEVICE_RE.test(device?.id ?? '')) return fail('bad-device', 400);
  let rec = await loadRecord(env, code);
  let changed = !rec; // first use: create the record
  if (!rec) rec = { tier, states: [], revoked: false };
  if (rec.revoked) return fail('revoked', 403);
  rec.devices ??= [];
  rec.swaps ??= [];
  const now = Date.now();
  const known = rec.devices.find((d) => d.id === device.id);
  if (known) {
    // Each issue rotates the phone's key generation, and downloads accept only the current one.
    // The same slot held by a copy of this phone's data (a different generation) must re-bind,
    // which uses one of the plan's moves: copies can't keep taking turns for free.
    // Free once in the first hour: the first answer may have been lost on the way to the phone.
    const lostFirstAnswer = known.gen === 1 && device.gen === undefined && now - known.added < 3_600_000;
    if (known.gen !== undefined && device.gen !== known.gen && !lostFirstAnswer) {
      rec.swaps = rec.swaps.filter((t) => now - t < 30 * DAY);
      if (rec.swaps.length >= SWAPS_PER_30_DAYS) return json({ error: 'swap-limit', retryAt: rec.swaps[0] + 30 * DAY }, 429);
      rec.swaps.push(now);
    }
    known.gen = (known.gen ?? 0) + 1;
    known.seen = now;
    changed = true;
  } else {
    if (rec.devices.length >= deviceLimit(rec)) {
      const devices = rec.devices.map((d) => ({ id: d.id.slice(0, 8), label: d.label, seen: d.seen }));
      if (!device.replace) return json({ error: 'devices-full', limit: deviceLimit(rec), devices }, 409);
      const old = rec.devices.find((d) => d.id.slice(0, 8) === device.replace);
      if (!old) return fail('bad-device', 400);
      rec.swaps = rec.swaps.filter((t) => now - t < 30 * DAY);
      if (rec.swaps.length >= SWAPS_PER_30_DAYS) return json({ error: 'swap-limit', retryAt: rec.swaps[0] + 30 * DAY }, 429);
      rec.devices = rec.devices.filter((d) => d !== old);
      rec.swaps.push(now);
    }
    rec.devices.push({ id: device.id, label: cleanLabel(device.label), added: now, seen: now, gen: 1 });
    changed = true;
  }
  if (changed) await saveRecord(env, code, rec);
  const gen = rec.devices.find((d) => d.id === device.id).gen;
  const iat = Math.floor(now / 1000);
  return json({ token: await sign(env, { code, tier: rec.tier, states: rec.states, device: device.id, gen, iat, exp: iat + TOKEN_DAYS * 86_400 }) });
}

/** The phone a request comes from (sent by the app). */
const deviceOf = (body) => ({
  id: String(body.device ?? ''), label: body.label, replace: typeof body.replace === 'string' ? body.replace.slice(0, 8) : undefined,
  gen: Number.isInteger(body.gen) ? body.gen : undefined, // the generation of the key this phone holds now
});

/** Best-effort per-IP limiter (memory only, never stored or logged). */
const hits = new Map();
export function limited(request, kind, max) {
  const ip = request.headers.get('CF-Connecting-IP') ?? '?';
  const hour = Math.floor(Date.now() / 3_600_000);
  const k = `${kind}|${ip}`;
  const h = hits.get(k);
  if (!h || h.hour !== hour) {
    if (hits.size > 10_000) hits.clear();
    hits.set(k, { hour, n: 1 });
    return false;
  }
  return ++h.n > max;
}

/**
 * "Lost your code?": Stripe re-sends the original receipt (it carries the restore code) to the
 * email the purchase was made with. We never store the email, and the answer is the same
 * whether or not a purchase exists, so nobody can probe who bought.
 */
async function findCode(env, body, waitUntil) {
  const email = String(body.email ?? '').trim().toLowerCase();
  if (!/^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,}$/i.test(email)) return fail('bad-email', 400);
  // Answer at once and do the Stripe work afterwards: the reply time must not reveal whether this
  // email bought. A few resends per email per instance, so nobody can flood a buyer with receipts.
  if (resendCapped(email)) return json({ ok: true });
  const work = resendReceipts(env, email).catch(() => undefined);
  if (waitUntil) waitUntil(work);
  else await work;
  return json({ ok: true });
}

const resends = new Map();
function resendCapped(email) {
  const now = Date.now();
  const recent = (resends.get(email) ?? []).filter((t) => now - t < 86_400_000);
  if (resends.size > 5000) resends.clear(); // memory only, never stored
  resends.set(email, [...recent, now]);
  return recent.length >= 3;
}

async function resendReceipts(env, email) {
  const list = await stripe(env, 'GET', `checkout/sessions?${new URLSearchParams({ 'customer_details[email]': email, status: 'complete', limit: '10' })}`);
  for (const s of list.data ?? []) {
    if (s.payment_status !== 'paid' || !CODE_RE.test(s.metadata?.code ?? '') || !s.payment_intent) continue;
    const pi = await stripe(env, 'GET', `payment_intents/${s.payment_intent}`);
    const charge = typeof pi.latest_charge === 'string' ? pi.latest_charge : pi.latest_charge?.id;
    if (!charge) continue;
    // Stripe emails a receipt when receipt_email changes: clear it, then set it back.
    await stripe(env, 'POST', `charges/${charge}`, { receipt_email: '' });
    await stripe(env, 'POST', `charges/${charge}`, { receipt_email: email });
  }
}

/** Reads at most `max` bytes of the body; larger bodies are refused without buffering them whole. */
export async function readCapped(request, max) {
  if (Number(request.headers.get('Content-Length') ?? 0) > max) throw new Error('bad-request');
  if (!request.body) return '';
  const reader = request.body.getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) { await reader.cancel().catch(() => undefined); throw new Error('bad-request'); }
    chunks.push(value);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) { all.set(c, at); at += c.byteLength; }
  return new TextDecoder().decode(all);
}

export async function readJson(request, max = 4096) {
  const text = await readCapped(request, max);
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    throw new Error('bad-request');
  }
  // Every endpoint takes a JSON object; anything else (null, a list, a number) is a client error, not a crash.
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('bad-request');
  return body;
}

// ---------- endpoints ----------

async function checkout(env, body) {
  const tier = Number(body.tier);
  const price = env[`PRICE_TIER${tier}`];
  if (!TIERS[tier] || !price) return fail('unknown-plan', 400);
  const code = newCode();
  const session = await stripe(env, 'POST', 'checkout/sessions', {
    mode: 'payment',
    'line_items[0][price]': price,
    'line_items[0][quantity]': '1',
    success_url: `${SITE}/app/#paid={CHECKOUT_SESSION_ID}`,
    cancel_url: `${SITE}/app/#paid=cancel`,
    allow_promotion_codes: 'true',
    'metadata[code]': code,
    'metadata[tier]': String(tier),
    'payment_intent_data[metadata][code]': code,
    'payment_intent_data[metadata][tier]': String(tier),
    // The buyer ticked "Send me OffgridSure news" (unticked by default). Stored with the
    // payment in Stripe, nowhere else; the admin's news emails go only to these buyers.
    ...(body.news === true ? { 'metadata[news]': '1' } : {}),
    // Shown on Stripe's receipt email: how the buyer unlocks a new phone.
    'payment_intent_data[description]': `OffgridSure - ${TIERS[tier].name}. Restore code: ${code}`,
  });
  return json({ url: session.url });
}

async function license(env, body) {
  if (!SESSION_RE.test(body.session ?? '')) return fail('bad-session', 400);
  const s = await stripe(env, 'GET', `checkout/sessions/${body.session}`);
  if (s.status !== 'complete' || s.payment_status !== 'paid') return fail('not-paid', 402);
  const code = s.metadata?.code;
  const tier = Number(s.metadata?.tier);
  if (!CODE_RE.test(code ?? '') || !TIERS[tier]) return fail('bad-session', 400);
  return issue(env, code, tier, deviceOf(body));
}

async function restore(env, body) {
  const code = String(body.code ?? '').toUpperCase();
  if (!CODE_RE.test(code)) return fail('bad-code', 400);
  const rec = await loadRecord(env, code);
  if (rec) return rec.revoked ? fail('revoked', 403) : issue(env, code, rec.tier, deviceOf(body));
  // Paid but never claimed (e.g. the phone died on the way back from Stripe): ask Stripe.
  const found = await stripe(env, 'GET', `payment_intents/search?${new URLSearchParams({ query: `metadata['code']:'${code}' AND status:'succeeded'` })}`);
  const pi = found.data?.[0];
  const tier = Number(pi?.metadata?.tier);
  return pi && TIERS[tier] ? issue(env, code, tier, deviceOf(body)) : fail('unknown-code', 404);
}

async function assign(env, body) {
  const lic = await verify(env, body.token);
  if (!lic) return fail('bad-license', 401);
  const state = String(body.state ?? '');
  if (!STATE_RE.test(state)) return fail('bad-state', 400);
  const rec = await loadRecord(env, lic.code);
  if (!rec || rec.revoked) return fail('revoked', 403);
  const problem = tokenProblem(rec, lic);
  if (problem) return fail(problem, problem === 'license-expired' ? 401 : 403);
  const { maps } = TIERS[rec.tier];
  if (maps !== 'all' && !rec.states.includes(state)) {
    if (rec.states.length >= maps) return fail('plan-full', 409);
    rec.states.push(state);
    await saveRecord(env, lic.code, rec);
  }
  return issue(env, lic.code, rec.tier, { id: lic.device, gen: lic.gen });
}

/**
 * A fresh key for this phone (before a download, or when the key is old). Expired keys are
 * accepted here (that's the point), but only the phone's current generation.
 */
async function refresh(env, body) {
  const lic = await verify(env, body.token);
  if (!lic) return fail('bad-license', 401);
  const rec = await loadRecord(env, lic.code);
  if (!rec || rec.revoked) return fail('revoked', 403);
  const problem = tokenProblem(rec, lic, 0); // time 0: expiry doesn't matter here
  if (problem) return fail(problem, 403);
  return issue(env, lic.code, rec.tier, { id: lic.device, gen: lic.gen });
}

/** Stripe-Signature check (t=<time>,v1=<hmac of "t.body">), 5-minute tolerance. */
async function verifyWebhook(env, payload, header) {
  // Stripe sends one v1 per active signing secret (several while a secret is being rolled), so
  // keep them all: keeping only the last would reject every refund/dispute event during a roll.
  const pairs = (header ?? '').split(',').map((kv) => kv.trim().split('='));
  const t = Number(pairs.find(([k]) => k === 't')?.[1]);
  const v1s = pairs.filter(([k, v]) => k === 'v1' && /^[0-9a-f]{64}$/i.test(v ?? '')).map(([, v]) => v).slice(0, 5);
  if (!t || Math.abs(Date.now() / 1000 - t) > 300 || !v1s.length) return false;
  const key = await hmacKey(env.STRIPE_WEBHOOK_SECRET);
  const data = enc.encode(`${t}.${payload}`);
  for (const v1 of v1s) {
    const sig = Uint8Array.from(v1.match(/../g), (h) => parseInt(h, 16));
    if (await crypto.subtle.verify('HMAC', key, sig, data)) return true;
  }
  return false;
}

async function webhook(env, request) {
  const payload = await readCapped(request, 1_000_000);
  if (!(await verifyWebhook(env, payload, request.headers.get('Stripe-Signature')))) {
    return fail('bad-signature', 400);
  }
  const event = JSON.parse(payload);
  const obj = event.data?.object ?? {};
  if (event.type === 'checkout.session.completed' && obj.payment_status === 'paid') {
    const code = obj.metadata?.code;
    const tier = Number(obj.metadata?.tier);
    if (CODE_RE.test(code ?? '') && TIERS[tier] && !(await loadRecord(env, code))) await saveRecord(env, code, { tier, states: [], revoked: false });
  }
  if (event.type === 'charge.refunded' || event.type === 'charge.dispute.created') {
    // Full refund or dispute: no new downloads. Maps already on the phone keep working offline.
    const piId = obj.payment_intent;
    const fullyRefunded = event.type === 'charge.dispute.created' || obj.amount_refunded >= obj.amount;
    if (piId && fullyRefunded) {
      const pi = await stripe(env, 'GET', `payment_intents/${piId}`);
      const code = pi.metadata?.code;
      if (CODE_RE.test(code ?? '')) {
        const rec = (await loadRecord(env, code)) ?? { tier: Number(pi.metadata.tier), states: [] };
        await saveRecord(env, code, { ...rec, revoked: true });
      }
    }
  }
  return json({ received: true });
}

/** No body back from a conditional GET: 412 for If-Match / If-Unmodified-Since, else 304 (not modified). */
export const preconditionStatus = (request) => (request.headers.has('If-Match') || request.headers.has('If-Unmodified-Since') ? 412 : 304);

/** Map files from the packs bucket, with Range (resumable downloads) and the license check. */
async function packs(env, request, path, security) {
  const m = /^\/packs\/(us-[a-z]{2})\/([a-z0-9][a-z0-9._-]{0,80})$/.exec(path);
  if (!m) return new Response('Not found', { status: 404, headers: security });
  const [, state, file] = m;
  const cfg = await loadConfig(env);
  // The start of a map download (not a resume): counted per plan, and logged on the license.
  const range = request.headers.get('Range');
  const starting = file === 'map.pmtiles' && request.method === 'GET' && (!range || /^bytes=0-/.test(range));
  if (file !== 'manifest.json' && paymentsOn(env, cfg) && !disasterUnlocked(cfg, state)) {
    const lic = await verify(env, (request.headers.get('Authorization') ?? '').replace(/^Bearer /, ''));
    if (!lic) return fail('license-required', 401);
    const rec = await loadRecord(env, lic.code);
    if (!rec || rec.revoked) return fail('revoked', 403);
    const problem = tokenProblem(rec, lic); // replaced by another phone, an older copy, or expired
    if (problem) return fail(problem, problem === 'license-expired' ? 401 : 403);
    if (TIERS[rec.tier].maps !== 'all' && !rec.states.includes(state)) return fail('not-in-plan', 403);
    if (starting) {
      markPlan(request, rec.tier);
      // Last 50 downloads on this license (time, state, phone): lets the owner answer support quickly.
      // Kept apart from the license record: rewriting the record here could undo a refund or a phone swap made a moment ago.
      const log = await loadDownloads(env, lic.code);
      log.push({ t: new Date().toISOString(), state, device: lic.device });
      await env.SITE.put(downloadsKey(lic.code), JSON.stringify(log.slice(-DOWNLOAD_LOG)), { httpMetadata: { contentType: 'application/json' } }).catch(() => undefined);
    }
  } else if (starting) {
    markPlan(request, paymentsOn(env, cfg) ? 'unlock' : 'free');
  }
  let obj;
  try {
    obj = await env.PACKS.get(`${state}/${file}`, { range: request.headers, onlyIf: request.headers });
  } catch {
    // R2 rejects ranges it can't satisfy (past the end, malformed, several ranges): 416, not a crash.
    const head = await env.PACKS.head(`${state}/${file}`);
    if (!head) return new Response('Not found', { status: 404, headers: security });
    return new Response(null, { status: 416, headers: { ...security, 'Content-Range': `bytes */${head.size}` } });
  }
  if (!obj) return new Response('Not found', { status: 404, headers: security });
  const headers = new Headers(security);
  obj.writeHttpMetadata(headers);
  headers.set('ETag', obj.httpEtag);
  headers.set('Accept-Ranges', 'bytes');
  headers.set('Cache-Control', file === 'manifest.json' ? 'no-cache' : 'private, max-age=300');
  if (!('body' in obj) || obj.body === undefined) return new Response(null, { status: preconditionStatus(request), headers });
  let status = 200;
  if (obj.range && request.headers.has('Range')) {
    // "bytes=-N" (the last N bytes) comes back as { suffix: N }.
    const suffix = 'suffix' in obj.range ? Math.min(obj.range.suffix, obj.size) : null;
    const offset = suffix !== null ? obj.size - suffix : obj.range.offset ?? 0;
    const length = suffix !== null ? suffix : obj.range.length ?? obj.size - offset;
    headers.set('Content-Range', `bytes ${offset}-${offset + length - 1}/${obj.size}`);
    headers.set('Content-Length', String(length));
    status = 206;
  } else {
    headers.set('Content-Length', String(obj.size));
  }
  return new Response(request.method === 'HEAD' ? null : obj.body, { status, headers });
}

/** The owner's banner for the app and site: only the message text, nothing about the visitor. */
async function announcement(env) {
  const a = (await loadConfig(env)).announcement;
  const body = a && (a.en || a.fr) ? { en: a.en ?? '', fr: a.fr ?? '', level: a.level === 'warning' ? 'warning' : 'info', updatedAt: a.updatedAt ?? null } : {};
  return json(body, 200, { 'Cache-Control': 'public, max-age=60', 'Access-Control-Allow-Origin': '*' });
}

const page = (title, text, security, form = '') => new Response(
  `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title>`
  + '<body style="font:17px/1.5 system-ui,sans-serif;background:#0d1117;color:#e6edf3;display:grid;place-items:center;min-height:90vh;margin:0;padding:16px">'
  + `<main style="max-width:420px"><h1 style="font-size:22px">${title}</h1><p>${text}</p>${form}</main></body></html>`,
  { status: 200, headers: { ...security, 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store',
    // This page's own policy: inline styles, and its one form posts back to itself.
    'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'" } });

/**
 * News unsubscribe. GET shows a confirm button (mail scanners open links, they don't press
 * buttons); POST unsubscribes (also the one-click POST Gmail and Apple Mail send).
 */
async function unsubscribe(env, request, url, security) {
  const email = await checkUnsubscribe(env, url.searchParams.get('e'), url.searchParams.get('t'));
  if (!email) return page('Link not valid', 'This unsubscribe link is incomplete. Reply to any OffgridSure email with "unsubscribe" and we will take you off the list.', security);
  if (request.method === 'POST') {
    await env.SITE.put(await unsubKey(env, email), '1');
    return page('You are unsubscribed', 'You will not get OffgridSure news anymore. Receipts and your restore code are not affected, and your maps keep working.', security);
  }
  if (request.method !== 'GET' && request.method !== 'HEAD') return fail('method-not-allowed', 405);
  return page('Unsubscribe from OffgridSure news?', 'One tap and you will not get our news emails anymore.', security,
    '<form method="post"><button style="font:inherit;font-weight:700;padding:14px 22px;border:0;border-radius:12px;background:#ff7a1a;color:#1a0e04">Unsubscribe</button></form>');
}

/** Handles /api/* and /packs/*; null for anything else. */
export async function handleApi(request, env, url, security, ctx) {
  const waitUntil = ctx?.waitUntil ? (p) => ctx.waitUntil(p) : null;
  if (url.pathname.startsWith('/packs/')) {
    if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Method not allowed', { status: 405, headers: security });
    return packs(env, request, url.pathname, security);
  }
  if (!url.pathname.startsWith('/api/')) return null;
  if (url.pathname === '/api/announcement' && (request.method === 'GET' || request.method === 'HEAD')) return announcement(env);
  if (url.pathname === '/api/unsubscribe') return unsubscribe(env, request, url, security);
  if (url.pathname === '/api/support') return handleSupport(env, request, security, { waitUntil });
  if (request.method !== 'POST') return fail('method-not-allowed', 405);
  const ready = env.STRIPE_SECRET_KEY && env.LICENSE_SECRET;
  try {
    switch (url.pathname) {
      case '/api/webhook': return env.STRIPE_WEBHOOK_SECRET ? await webhook(env, request) : fail('not-configured', 503);
      case '/api/checkout':
        // Each call opens a Stripe session: limited per network so nobody can flood the account.
        if (limited(request, 'checkout', 20)) return fail('rate-limited', 429);
        return ready ? await checkout(env, await readJson(request)) : fail('not-configured', 503);
      case '/api/license':
        if (limited(request, 'license', 30)) return fail('rate-limited', 429);
        return ready ? await license(env, await readJson(request)) : fail('not-configured', 503);
      case '/api/restore':
        if (limited(request, 'restore', 30)) return fail('rate-limited', 429);
        return ready ? await restore(env, await readJson(request)) : fail('not-configured', 503);
      case '/api/find-code':
        if (limited(request, 'find', 5)) return fail('rate-limited', 429);
        return ready ? await findCode(env, await readJson(request), waitUntil) : fail('not-configured', 503);
      case '/api/refresh':
        if (limited(request, 'refresh', 60)) return fail('rate-limited', 429);
        return ready ? await refresh(env, await readJson(request)) : fail('not-configured', 503);
      case '/api/assign':
        if (limited(request, 'assign', 60)) return fail('rate-limited', 429);
        return ready ? await assign(env, await readJson(request)) : fail('not-configured', 503);
      default: return fail('not-found', 404);
    }
  } catch (err) {
    if (err instanceof Error && err.message === 'bad-request') return fail('bad-request', 400);
    return fail('server-error', 500); // no details: nothing about the buyer or Stripe leaks out
  }
}
