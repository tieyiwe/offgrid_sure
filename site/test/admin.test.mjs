// Local test for the owner admin (site/admin.js) through the real Worker entry (site/worker.js).
// Run: node site/test/admin.test.mjs   (every line must print ok)
// Mocks: in-memory R2 buckets, Stripe API, and Cloudflare Access (an RSA key made here signs test JWTs).
import { register } from 'node:module';
import { generateKeyPairSync, createSign } from 'node:crypto';
import { readFileSync } from 'node:fs';

// wrangler bundles site/admin-ui/* as text (the "Text" rule in wrangler.jsonc); do the same for Node.
register('data:text/javascript,' + encodeURIComponent(`
export async function load(url, context, next) {
  if (/\\/admin-ui\\/[^/]+\\.(html|css|js|svg)$/.test(url)) {
    const { readFile } = await import('node:fs/promises');
    const text = await readFile(new URL(url), 'utf8');
    return { format: 'module', source: 'export default ' + JSON.stringify(text), shortCircuit: true };
  }
  return next(url, context);
}`));

const { default: worker } = await import('../worker.js');
const { STATES } = await import('../admin.js');

const ok = (c, m) => { if (!c) { console.log('FAIL', m); process.exitCode = 1; } else console.log('ok  ', m); };

// ---------- in-memory R2 ----------
const store = new Map(); // key -> { v, etag, meta, uploaded }
let etagN = 0;
const bucket = (prefix) => ({
  async get(key, opts = {}) {
    const o = store.get(prefix + key); if (!o) return null;
    const bytes = new TextEncoder().encode(o.v);
    return { key, size: bytes.length, etag: o.etag, httpEtag: `"${o.etag}"`, customMetadata: o.meta, body: new Blob([bytes]).stream(),
      text: async () => o.v, json: async () => JSON.parse(o.v), writeHttpMetadata() {} };
  },
  async put(key, v, opts = {}) {
    const cur = store.get(prefix + key);
    if (opts.onlyIf?.etagMatches && (!cur || cur.etag !== opts.onlyIf.etagMatches)) return null;
    const o = { v: String(v), etag: `e${++etagN}`, meta: opts.customMetadata ?? {}, uploaded: new Date() };
    store.set(prefix + key, o);
    return { key, etag: o.etag };
  },
  async delete(key) { store.delete(prefix + key); },
  async list({ prefix: p = '', cursor, limit = 2 } = {}) { // tiny pages to exercise the cursor loop
    const keys = [...store.keys()].filter((k) => k.startsWith(prefix + p)).sort();
    const start = cursor ? Number(cursor) : 0;
    const page = keys.slice(start, start + limit);
    const more = start + limit < keys.length;
    return { objects: page.map((k) => ({ key: k.slice(prefix.length), customMetadata: store.get(k).meta, uploaded: store.get(k).uploaded })),
      truncated: more, cursor: more ? String(start + limit) : undefined };
  },
});

// ---------- Cloudflare Access mock ----------
const TEAM = 'offgridtest.cloudflareaccess.com';
const AUD = 'aud-tag-123';
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const { privateKey: otherKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256', use: 'sig' };
const b64u = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
function jwt(claims = {}, { key = privateKey, kid = 'k1', alg = 'RS256' } = {}) {
  const now = Math.floor(Date.now() / 1000);
  const body = `${b64u({ alg, kid, typ: 'JWT' })}.${b64u({ aud: [AUD], email: 'Owner@Example.com', iss: `https://${TEAM}`, iat: now, nbf: now, exp: now + 3600, type: 'app', ...claims })}`;
  return `${body}.${createSign('RSA-SHA256').update(body).sign(key).toString('base64url')}`;
}
let certFetches = 0;

// ---------- Stripe mock ----------
const DAY = 86400;
const now = Math.floor(Date.now() / 1000);
const pis = [
  { id: 'pi_today00001', created: now - 60, amount: 999, amount_received: 999, currency: 'usd', status: 'succeeded', livemode: true, metadata: { tier: '1', code: 'PAYD-AAAA-BBBB' } },
  { id: 'pi_week000001', created: now - 3 * DAY, amount: 2699, amount_received: 2699, currency: 'usd', status: 'succeeded', livemode: true, metadata: { tier: '2', code: 'PAYD-CCCC-DDDD' } },
  { id: 'pi_month00001', created: now - 20 * DAY, amount: 8999, amount_received: 8999, currency: 'usd', status: 'succeeded', livemode: true, metadata: { tier: '3', code: 'PAYD-EEEE-FFFF' } },
  { id: 'pi_old0000001', created: now - 100 * DAY, amount: 8999, amount_received: 8999, currency: 'usd', status: 'succeeded', livemode: true, metadata: { tier: '3', code: 'PAYD-GGGG-HHHH' } },
  { id: 'pi_other', created: now - 100, amount: 500, amount_received: 500, currency: 'usd', status: 'succeeded', livemode: true, metadata: {} },
];
const stripeCalls = [];
const statsQueries = [];
globalThis.fetch = async (input, init = {}) => {
  const u = new URL(typeof input === 'string' ? input : input.url);
  if (u.host === TEAM && u.pathname === '/cdn-cgi/access/certs') {
    certFetches++;
    return Response.json({ keys: [jwk], public_cert: { kid: 'k1', cert: 'x' } });
  }
  if (u.host === 'api.cloudflare.com' && u.pathname.endsWith('/analytics_engine/sql')) {
    statsQueries.push(String(init.body));
    if (init.headers?.Authorization !== 'Bearer cf-token') return new Response('no', { status: 403 });
    const hour = new Date(Date.now() - 3600_000).toISOString().slice(0, 13).replace('T', ' ') + ':00:00';
    const sql = String(init.body);
    if (sql.includes("INTERVAL '1' MINUTE")) {
      const m = new Date(Math.floor(Date.now() / 60_000) * 60_000 - 60_000).toISOString().slice(0, 19).replace('T', ' ');
      return Response.json({ data: [{ m, e: 'page', entry: '1', n: 5 }, { m, e: 'app', entry: '0', n: 2 }, { m, e: 'checkout', entry: '0', n: 1 }] });
    }
    if (sql.includes("INTERVAL '5' MINUTE")) return Response.json({ data: [{ c: 'US', r: 'FL', dev: 'phone', n: 4 }, { c: 'CA', r: 'ON', dev: 'desktop', n: 3 }] });
    if (sql.includes('ORDER BY timestamp') && sql.includes('blob1 AS e')) return Response.json({ data: [{ t: '2026-12-03 10:00:00', e: 'download', d: 'us-md', c: 'US', r: 'MD', dev: 'phone', os: 'iOS' }] });
    if (sql.includes('toStartOfInterval')) return Response.json({ data: [
      { e: 'page', d: '/', plan: '', entry: '1', h: hour, n: 10 }, { e: 'page', d: '/faq', plan: '', entry: '0', h: hour, n: 4 },
      { e: 'app', d: '', plan: '', entry: '1', h: hour, n: 3 }, { e: 'download', d: 'us-md', plan: '2', entry: '0', h: hour, n: 2 },
      { e: 'download', d: 'us-fl', plan: 'free', entry: '0', h: hour, n: 1 }, { e: 'checkout', d: '', plan: '', entry: '0', h: hour, n: 1 }] });
    if (sql.includes('ORDER BY timestamp')) return Response.json({ data: [{ t: hour, s: 'us-md', c: 'US', r: 'MD', dev: 'phone', os: 'iOS', plan: '2' }] });
    return Response.json({ data: [{ e: 'page', c: 'US', r: 'MD', dev: 'phone', os: 'iOS', n: 9 }, { e: 'app', c: 'CA', r: 'ON', dev: 'desktop', os: 'Windows', n: 4 }, { e: 'download', c: 'US', r: 'MD', dev: 'phone', os: 'iOS', n: 3 }] });
  }
  if (u.host === 'api.stripe.com') {
    stripeCalls.push(u.pathname + u.search);
    if (init.headers?.Authorization !== 'Bearer sk_live_secretvalue') return Response.json({ error: { message: 'bad key' } }, { status: 401 });
    if (u.pathname === '/v1/payment_intents/search') {
      const q = u.searchParams.get('query');
      const m = /metadata\['code'\]:'([^']+)'/.exec(q);
      if (m) return Response.json({ data: pis.filter((p) => p.metadata.code === m[1]), has_more: false });
      // paginate two per page to exercise next_page
      const start = Number(u.searchParams.get('page') ?? 0);
      const data = pis.slice(start, start + 2);
      const more = start + 2 < pis.length;
      return Response.json({ data, has_more: more, next_page: more ? String(start + 2) : null });
    }
    if (u.pathname.startsWith('/v1/payment_intents/')) {
      const pi = pis.find((p) => p.id === u.pathname.split('/').pop());
      return pi ? Response.json(pi) : Response.json({ error: { message: 'No such payment_intent' } }, { status: 404 });
    }
    if (u.pathname === '/v1/refunds') return Response.json({ data: [{ id: 're_1', status: 'succeeded', created: now - 2 * DAY, amount: 999, currency: 'usd' }], has_more: false });
    if (u.pathname === '/v1/disputes') return Response.json({ data: [{ id: 'dp_1', status: 'needs_response' }, { id: 'dp_2', status: 'lost' }], has_more: false });
  }
  throw new Error('unexpected fetch ' + u);
};

const env = {
  SITE: bucket('site:'), PACKS: bucket('packs:'), PAYMENTS: 'off',
  PRICE_TIER1: 'price_1', PRICE_TIER2: 'price_2', PRICE_TIER3: 'price_3',
  STRIPE_SECRET_KEY: 'sk_live_secretvalue', STRIPE_WEBHOOK_SECRET: 'whsec_x', LICENSE_SECRET: 'secret',
  ACCESS_TEAM: 'offgridtest', ACCESS_AUD: AUD, ADMIN_EMAILS: 'owner@example.com, partner@example.com, ops@example.com,Relief@Example.com',
};
// Two published packs, a public page, and a buyer's license.
store.set('packs:us-md/manifest.json', { v: JSON.stringify({ id: 'us-md', version: '2026-12-01T10:00Z', files: [{ name: 'map.pmtiles', size: 1000 }, { name: 'search.sqlite', size: 900, download: { size: 300 } }] }), etag: 'm1', meta: {} });
store.set('packs:us-md/map.pmtiles', { v: 'MDTILES', etag: 'm2', meta: {} });
store.set('packs:us-fl/manifest.json', { v: JSON.stringify({ id: 'us-fl', version: '2026-12-02T01:00Z', files: [{ name: 'map.pmtiles', size: 5000 }] }), etag: 'm3', meta: {} });
store.set('packs:us-fl/map.pmtiles', { v: 'FLTILES', etag: 'm4', meta: {} });
store.set('site:index.html', { v: '<h1>home</h1>', etag: 's1', meta: {} });
await env.SITE.put('.licenses/PAYD-AAAA-BBBB.json', JSON.stringify({ tier: 1, states: ['us-md'], revoked: false })); // old-style record: no metadata
store.get('site:.licenses/PAYD-AAAA-BBBB.json').meta = {};

const ORIGIN = 'https://offgridsure.com';
const GOOD = jwt();
let token = GOOD; // the admin making the calls below (switched per section so the 20 writes/min limit isn't hit)
function req(path, { method = 'GET', body, token: tk = token, headers = {}, origin = ORIGIN, csrf = true } = {}) {
  const h = { ...headers };
  if (tk) h['Cf-Access-Jwt-Assertion'] = tk;
  if (path.startsWith('/admin_pro/api/') && csrf) {
    h['X-Admin'] = '1';
    h['Sec-Fetch-Site'] = 'same-origin';
    if (method === 'POST') { h.Origin = origin; h['Content-Type'] = 'application/json'; }
  }
  return worker.fetch(new Request(ORIGIN + path, { method, headers: h, body: body === undefined ? undefined : (typeof body === 'string' ? body : JSON.stringify(body)) }), env);
}
const J = async (p) => { const r = await p; let b = null; try { b = await r.json(); } catch {} return [r.status, b, r]; };

// ---------- catalog in sync with the app ----------
const appIds = [...readFileSync(new URL('../../app/src/pack/config.ts', import.meta.url), 'utf8').matchAll(/entry\('(us-[a-z]{2})'/g)].map((m) => m[1]);
ok(appIds.length === 51 && JSON.stringify(appIds) === JSON.stringify(Object.keys(STATES)), 'admin STATES matches app CATALOG (51 states)');

// ---------- fail closed ----------
for (const k of ['ACCESS_AUD', 'ACCESS_TEAM', 'ADMIN_EMAILS']) {
  const saved = env[k]; env[k] = '';
  ok((await req('/admin_pro')).status === 404, `no ${k} -> /admin 404`);
  ok((await req('/admin_pro/api/me')).status === 404, `no ${k} -> api 404`);
  env[k] = saved;
}
env.ACCESS_TEAM = 'evil.example.com';
ok((await req('/admin_pro')).status === 404, 'ACCESS_TEAM not a cloudflareaccess.com host -> 404');
env.ACCESS_TEAM = 'offgridtest';

// ---------- Access JWT ----------
ok((await req('/admin_pro', { token: null })).status === 403, 'no JWT -> 403');
ok((await req('/admin_pro/api/me', { token: null })).status === 403, 'no JWT on api -> 403');
ok((await req('/admin_pro', { token: 'garbage' })).status === 403, 'malformed JWT -> 403');
ok((await req('/admin_pro', { token: jwt({ aud: ['other-aud'] }) })).status === 403, 'wrong aud -> 403');
ok((await req('/admin_pro', { token: jwt({ exp: Math.floor(Date.now() / 1000) - 120 }) })).status === 403, 'expired -> 403');
ok((await req('/admin_pro', { token: jwt({ nbf: Math.floor(Date.now() / 1000) + 600 }) })).status === 403, 'not yet valid -> 403');
ok((await req('/admin_pro', { token: jwt({ email: 'intruder@example.com' }) })).status === 403, 'email not allowed -> 403');
ok((await req('/admin_pro', { token: jwt({ email: undefined }) })).status === 403, 'service token without email -> 403');
ok((await req('/admin_pro', { token: jwt({ iss: 'https://other.cloudflareaccess.com' }) })).status === 403, 'wrong issuer -> 403');
ok((await req('/admin_pro', { token: jwt({}, { key: otherKey }) })).status === 403, 'signed by another key -> 403');
ok((await req('/admin_pro', { token: jwt({}, { alg: 'HS256' }) })).status === 403, 'alg other than RS256 -> 403');
ok((await req('/admin_pro', { token: jwt({}, { kid: 'unknown' }) })).status === 403, 'unknown kid -> 403');
const tampered = GOOD.split('.'); tampered[1] = b64u({ ...JSON.parse(Buffer.from(tampered[1], 'base64url')), email: 'partner@example.com' });
ok((await req('/admin_pro', { token: tampered.join('.') })).status === 403, 'tampered payload -> 403');

// ---------- pages ----------
const page = await req('/admin_pro');
const html = await page.text();
ok(page.status === 200 && html.includes('<script type="module" src="/admin_pro/admin.js">'), 'good JWT -> admin page at /admin_pro');
for (const old of ['/admin', '/admin/', '/admin/admin.js', '/admin/api/me', '/Admin_Pro', '/admin_pro2']) {
  ok((await req(old)).status === 404, `old or look-alike path ${old} -> 404 even when logged in`);
}
ok(/script-src 'self'/.test(page.headers.get('Content-Security-Policy')) && !/unsafe-inline/.test(page.headers.get('Content-Security-Policy')), 'strict CSP');
ok(page.headers.get('X-Frame-Options') === 'DENY' && /noindex/.test(page.headers.get('X-Robots-Tag')) && page.headers.get('Cache-Control') === 'no-store', 'DENY framing, noindex header, no-store');
ok(html.includes('name="robots" content="noindex'), 'robots meta noindex');
ok(!/<script>|style=|\son[a-z]+=/.test(html), 'page has no inline script/style/handlers');
ok((await req('/admin_pro/')).status === 200 && (await req('/admin_pro/admin.css')).headers.get('Content-Type').startsWith('text/css'), 'css served');
const js = await req('/admin_pro/admin.js');
ok(js.headers.get('Content-Type').startsWith('text/javascript') && (await js.text()).includes('X-Admin'), 'js served');
ok(!readFileSync(new URL('../admin-ui/admin.js', import.meta.url), 'utf8').includes('innerHTML'), 'UI never uses innerHTML');
ok((await req('/admin_pro/nothing')).status === 404, 'unknown admin path -> 404');
ok((await req('//admin', { token: null })).status === 403 && (await req('/%61dmin', { token: null })).status === 403, 'look-alike paths still gated');
ok((await req('/admin.html', { token: null })).status === 403, '/admin.html gated, never a static file');
ok((await req('/admin_pro', { method: 'POST', body: '{}' })).status === 405, 'POST to page -> 405');
ok((await worker.fetch(new Request('https://www.offgridsure.com/admin_pro'), env)).status === 301, 'www redirects to apex (Access applies there)');
ok((await worker.fetch(new Request('http://offgridsure.com/admin_pro', { headers: { 'Cf-Access-Jwt-Assertion': GOOD } }), env)).status === 404, 'plain http -> 404');
ok((await req('/.admin/config.json', { token: null })).status === 404 && (await req('/.licenses/PAYD-AAAA-BBBB.json', { token: null })).status === 404, 'admin data never served publicly');
ok((await req('/', { token: null })).status === 200, 'public site unaffected');
ok(certFetches === 1, 'Access keys fetched once and cached');

// ---------- admin on its own host (admin.offgridsure.com) ----------
{
  const ADM = 'https://admin.offgridsure.com';
  const at = (origin, path, init = {}) => worker.fetch(new Request(origin + path, { ...init, headers: { 'Cf-Access-Jwt-Assertion': GOOD, ...(init.headers ?? {}) } }), env);
  const api = (origin) => at(origin, '/admin_pro/api/me', { headers: { 'X-Admin': '1', 'Sec-Fetch-Site': 'same-origin', Origin: origin } });
  ok((await at(ADM, '/admin_pro')).status === 404, 'before the move: the admin host has no admin');
  Object.assign(env, { ADMIN_HOST: 'admin.offgridsure.com', ADMIN_ON_MAIN: 'on' });
  ok((await at(ADM, '/admin_pro')).status === 200 && (await api(ADM)).status === 200, 'moving: admin answers on its own host');
  ok((await at(ORIGIN, '/admin_pro')).status === 200, 'moving: the old address still works');
  ok((await worker.fetch(new Request(ADM + '/admin_pro'), env)).status === 403, 'admin host still needs the Access login');
  const root = await at(ADM, '/');
  ok(root.status === 302 && root.headers.get('Location') === ADM + '/admin_pro/', 'admin host root -> the admin');
  ok((await at(ADM, '/app/')).status === 404 && (await at(ADM, '/api/announcement')).status === 404, 'admin host serves nothing of the public site');
  ok((await worker.fetch(new Request(ADM + '/admin_pro/api/me', { headers: { 'Cf-Access-Jwt-Assertion': GOOD, 'X-Admin': '1', Origin: ORIGIN } }), env)).status === 403, 'cross-host API call refused');
  env.ADMIN_ON_MAIN = 'off';
  ok((await at(ORIGIN, '/admin_pro')).status === 404 && (await api(ORIGIN)).status === 404, 'moved: offgridsure.com has no admin at all');
  ok((await at(ADM, '/admin_pro')).status === 200, 'moved: admin host works');
  env.ADMIN_HOST = 'evil.example.com';
  ok((await at(ORIGIN, '/admin_pro')).status === 200 && (await worker.fetch(new Request('https://evil.example.com/admin_pro', { headers: { 'Cf-Access-Jwt-Assertion': GOOD } }), env)).status === 404, 'a host outside offgridsure.com is ignored');
  delete env.ADMIN_HOST; delete env.ADMIN_ON_MAIN;
}

// ---------- CSRF / same-origin ----------
ok((await req('/admin_pro/api/me', { csrf: false })).status === 403, 'missing X-Admin header -> 403');
ok((await req('/admin_pro/api/me', { csrf: false, headers: { 'X-Admin': '1', 'Sec-Fetch-Site': 'cross-site' } })).status === 403, 'cross-site fetch -> 403');
ok((await req('/admin_pro/api/comp', { method: 'POST', body: { tier: 3 }, origin: 'https://evil.example' })).status === 403, 'foreign Origin -> 403');
ok((await req('/admin_pro/api/comp', { method: 'POST', body: { tier: 3 }, csrf: false, headers: { 'X-Admin': '1', Origin: ORIGIN, 'Content-Type': 'text/plain' } })).status === 403, 'non-JSON content type -> 403');
ok((await req('/admin_pro/api/comp', { method: 'POST', body: { tier: 3 }, csrf: false, headers: { 'X-Admin': '1', 'Content-Type': 'application/json' } })).status === 403, 'POST without Origin -> 403');
ok((await req('/admin_pro/api/comp', { method: 'POST', body: 'x'.repeat(9000) })).status === 400, 'oversized body -> 400');
ok((await req('/admin_pro/api/comp', { method: 'POST', body: '[1]' })).status === 400, 'non-object JSON -> 400');
const [sm, bm, rm] = await J(req('/admin_pro/api/me'));
ok(sm === 200 && bm.email === 'owner@example.com' && rm.headers.get('Cache-Control') === 'no-store' && /noindex/.test(rm.headers.get('X-Robots-Tag')), 'me -> email, no-store, noindex');
ok(!rm.headers.get('Access-Control-Allow-Origin'), 'no CORS on admin api');

// ---------- dashboard ----------
const [sd, d] = await J(req('/admin_pro/api/dashboard?tz=0'));
ok(sd === 200, 'dashboard ok');
ok(d.sales.windows.today.count === 1 && d.sales.windows.today.revenue.usd === 999, 'sales today');
ok(d.sales.windows.d7.count === 2 && d.sales.windows.d30.count === 3 && d.sales.windows.all.count === 4, 'sales 7/30/all');
ok(d.sales.windows.all.revenue.usd === 999 + 2699 + 8999 * 2 && d.sales.windows.all.byTier[3].count === 2, 'revenue and plan mix');
ok(d.sales.otherPayments === 1, 'payments without a plan counted apart');
ok(d.sales.refunds.d30 === 1 && d.sales.disputes.all === 2 && d.sales.disputes.open === 1, 'refunds and disputes');
ok(d.licenses.total === 1 && d.licenses.active === 1 && d.licenses.byTier[1] === 1, 'license count (record without metadata read)');
ok(d.setup.stripeMode === 'live' && d.setup.webhookSecret && !JSON.stringify(d).includes('secretvalue'), 'setup checks without secret values');
ok(stripeCalls.some((c) => c.includes('page=2')), 'Stripe search paginated');
ok((await req('/admin_pro/api/dashboard?tz=abc')).status === 400, 'bad tz rejected');

// ---------- license lookup + actions ----------
let [sl, l] = await J(req('/admin_pro/api/license?q=payd-aaaa-bbbb'));
ok(sl === 200 && l.license.tier === 1 && l.license.states[0].id === 'us-md' && !l.license.revoked, 'lookup by code (case-insensitive)');
ok(l.payment.id === 'pi_today00001' && l.payment.url === 'https://dashboard.stripe.com/payments/pi_today00001', 'Stripe dashboard link');
[sl, l] = await J(req('/admin_pro/api/license?q=pi_week000001'));
ok(sl === 200 && l.code === 'PAYD-CCCC-DDDD' && l.license === null && l.payment.tier === 2, 'lookup by payment id; unclaimed purchase shown');
ok((await req('/admin_pro/api/license?q=../../x')).status === 400, 'bad lookup input -> 400');
ok((await req('/admin_pro/api/license?q=ZZZZ-ZZZZ-ZZZZ')).status === 404, 'unknown code -> 404');

const upd = (body) => J(req('/admin_pro/api/license/update', { method: 'POST', body }));
let [su, u] = await upd({ code: 'PAYD-AAAA-BBBB', revoked: true, reason: 'chargeback' });
ok(su === 200 && u.license.revoked, 'revoke');
const lic = (code) => JSON.parse(store.get(`site:.licenses/${code}.json`).v);
ok(lic('PAYD-AAAA-BBBB').revoked === true && store.get('site:.licenses/PAYD-AAAA-BBBB.json').meta.revoked === '1', 'revoked in R2 (+ metadata)');
[su, u] = await upd({ code: 'PAYD-AAAA-BBBB', revoked: false });
ok(su === 200 && !u.license.revoked, 'un-revoke');
[su, u] = await upd({ code: 'PAYD-AAAA-BBBB', states: ['us-fl'] });
ok(su === 200 && u.license.states.map((s) => s.id).join() === 'us-fl', 'state swap MD -> FL');
ok((await upd({ code: 'PAYD-AAAA-BBBB', states: ['us-fl', 'us-tx'] }))[0] === 400, 'too many states for plan -> 400');
[su, u] = await upd({ code: 'PAYD-AAAA-BBBB', tier: 2, states: ['us-fl', 'us-tx'] });
ok(su === 200 && u.license.tier === 2 && u.license.states.length === 2, 'upgrade to 5 states + add state');
ok((await upd({ code: 'PAYD-AAAA-BBBB', states: ['us-xx'] }))[0] === 400, 'unknown state -> 400');
ok((await upd({ code: 'PAYD-AAAA-BBBB', tier: 7 }))[0] === 400, 'bad tier -> 400');
ok((await upd({ code: 'PAYD-AAAA-BBBB', revoked: 'yes' }))[0] === 400, 'bad revoked type -> 400');
ok((await upd({ code: 'NOPE-NOPE-NOPE', revoked: true }))[0] === 400, 'bad code -> 400');
[su, u] = await upd({ code: 'PAYD-CCCC-DDDD', states: ['us-md'] });
ok(su === 200 && lic('PAYD-CCCC-DDDD').tier === 2 && lic('PAYD-CCCC-DDDD').states[0] === 'us-md', 'unclaimed paid code: record created from Stripe');

// ---------- comp licenses ----------
token = jwt({ email: 'ops@example.com' });
let [sc, c] = await J(req('/admin_pro/api/comp', { method: 'POST', body: { tier: 3, note: 'Press: Local News' } }));
ok(sc === 200 && c.codes.length === 1 && /^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/.test(c.codes[0]), 'comp code generated');
const comp = lic(c.codes[0]);
ok(comp.tier === 3 && comp.comp === true && comp.revoked === false && comp.states.length === 0 && comp.note === 'Press: Local News', 'comp record in R2');
ok((await J(req('/admin_pro/api/comp', { method: 'POST', body: { tier: 1, count: 3 } })))[1].codes.length === 3, 'batch of comp codes');
ok((await req('/admin_pro/api/comp', { method: 'POST', body: { tier: 1, count: 100 } })).status === 400, 'too many comps -> 400');
ok((await req('/admin_pro/api/comp', { method: 'POST', body: { tier: 1, note: 'x'.repeat(201) } })).status === 400, 'note too long -> 400');
// The existing restore endpoint accepts comp codes (record loaded from R2 first).
const restore = await worker.fetch(new Request(ORIGIN + '/api/restore', { method: 'POST', body: JSON.stringify({ code: c.codes[0], device: 'f'.repeat(32) }) }), env);
const tok = (await restore.json()).token;
ok(restore.status === 200 && JSON.parse(Buffer.from(tok.split('.')[0], 'base64url')).tier === 3, '/api/restore accepts a comp code');
const [, d2] = await J(req('/admin_pro/api/dashboard?tz=0'));
ok(d2.licenses.comp === 4 && d2.licenses.recentComps.length === 4 && d2.licenses.total === 6, 'comps counted from listing metadata');
const [, ls] = await J(req('/admin_pro/api/licenses'));
ok(ls.comp === 4 && ls.recentComps.some((r) => r.code === c.codes[0] && r.tier === 3), 'licenses endpoint lists recent comps');

// ---------- disaster unlock + payments switch ----------
token = jwt({ email: 'relief@example.com' }); // allowlist match is case-insensitive
const pack = (state, token) => worker.fetch(new Request(`${ORIGIN}/packs/${state}/map.pmtiles`, { headers: token ? { Authorization: 'Bearer ' + token } : {} }), env);
ok((await pack('us-fl')).status === 200, 'payments off (env): free download');
ok((await req('/admin_pro/api/payments', { method: 'POST', body: { value: 'on' } })).status === 400, 'payments on without confirmation -> 400');
const savedHook = env.STRIPE_WEBHOOK_SECRET; env.STRIPE_WEBHOOK_SECRET = '';
const [sn, bn] = await J(req('/admin_pro/api/payments', { method: 'POST', body: { value: 'on', confirm: 'ON' } }));
ok(sn === 409 && bn.missing.includes('STRIPE_WEBHOOK_SECRET'), 'payments on refused while setup incomplete');
env.STRIPE_WEBHOOK_SECRET = savedHook;
let [sp, p] = await J(req('/admin_pro/api/payments', { method: 'POST', body: { value: 'on', confirm: 'ON' } }));
ok(sp === 200 && p.payments.effective === 'on' && p.payments.override === 'on', 'payments switched on');
ok(JSON.parse(store.get('site:.admin/config.json').v).payments === 'on', 'payments stored in .admin/config.json');
ok((await pack('us-fl')).status === 401, 'payments on: license required');
ok((await pack('us-fl', tok)).status === 200, 'payments on: comp all-states license downloads');

let [sx, x] = await J(req('/admin_pro/api/disaster', { method: 'POST', body: { state: 'us-fl', note: 'Hurricane test' } }));
ok(sx === 200 && x.unlocks.length === 1 && x.unlocks[0].state === 'us-fl', 'disaster unlock created');
const until = Date.parse(JSON.parse(store.get('site:.admin/config.json').v).disasterUnlock['us-fl']);
ok(Math.abs(until - (Date.now() + 30 * 86400000)) < 60000, 'default 30 days');
ok((await pack('us-fl')).status === 200, 'disaster unlock: download without license');
ok((await pack('us-md')).status === 401, 'other states still need a license');
ok((await req('/admin_pro/api/disaster', { method: 'POST', body: { state: 'us-md', days: 0 } })).status === 400, 'bad days -> 400');
ok((await req('/admin_pro/api/disaster', { method: 'POST', body: { state: 'xx' } })).status === 400, 'bad state -> 400');
const [, cfg] = await J(req('/admin_pro/api/config'));
ok(cfg.unlocks.length === 1 && cfg.unlocks[0].note === 'Hurricane test' && cfg.payments.effective === 'on', 'config shows active unlocks');
[sx, x] = await J(req('/admin_pro/api/disaster', { method: 'POST', body: { state: 'us-fl', end: true } }));
ok(sx === 200 && x.unlocks.length === 0, 'end unlock now');
ok((await pack('us-fl')).status === 401, 'ended unlock: license required again');
[sp, p] = await J(req('/admin_pro/api/payments', { method: 'POST', body: { value: 'off' } }));
ok(sp === 200 && p.payments.effective === 'off' && (await pack('us-md')).status === 200, 'payments off from admin: free again');
[sp, p] = await J(req('/admin_pro/api/payments', { method: 'POST', body: { value: 'default' } }));
ok(sp === 200 && p.payments.override === null && p.payments.effective === 'off', 'payments back to wrangler value');

// ---------- maps catalog ----------
const [sk, k] = await J(req('/admin_pro/api/catalog'));
const md = k.states.find((s) => s.id === 'us-md');
ok(sk === 200 && k.states.length === 51 && md.published && md.version === '2026-12-01T10:00Z' && md.download === 1300 && md.installed === 1900, 'catalog: published state with version and size');
ok(k.states.filter((s) => !s.published).length === 49, 'catalog: missing states flagged');

// ---------- support tickets ----------
const relief = jwt({ email: 'relief@example.com' });
const TID = 'T-20261203-7K2P';
const ticket = { id: TID, created: '2026-12-03T10:00:00.000Z', updated: '2026-12-03T10:00:00.000Z', status: 'new', email: 'jane@example.com', issue: 'restore', message: 'Code says phones are full', lang: 'fr', app: { maps: ['us-md'] }, history: [{ t: '2026-12-03T10:00:00.000Z', by: 'customer', action: 'created' }] };
await env.SITE.put(`.support/tickets/${TID}.json`, JSON.stringify(ticket), { customMetadata: { status: 'new', created: ticket.created, issue: 'restore', email: ticket.email } });
let [st, tk] = await J(req('/admin_pro/api/tickets', { token: relief }));
ok(st === 200 && tk.tickets.length === 1 && tk.tickets[0].id === TID && tk.tickets[0].status === 'new', 'tickets listed from R2 metadata');
[st, tk] = await J(req(`/admin_pro/api/ticket?id=${TID}`, { token: relief }));
ok(st === 200 && tk.ticket.message === ticket.message, 'ticket detail');
ok((await req('/admin_pro/api/ticket?id=../x', { token: relief })).status === 400, 'bad ticket id -> 400');
ok((await req('/admin_pro/api/ticket?id=T-20261203-ZZZZ', { token: relief })).status === 400, 'unknown ticket -> 400');
[st, tk] = await J(req('/admin_pro/api/ticket/update', { method: 'POST', token: relief, body: { id: TID, status: 'open', note: 'Checked license' } }));
ok(st === 200 && tk.ticket.status === 'open' && tk.ticket.history.some((h) => h.action === 'note' && h.note === 'Checked license') && tk.mailed === null, 'status + private note, no email');
ok(store.get(`site:.support/tickets/${TID}.json`).meta.status === 'open', 'listing metadata follows the status');
ok((await req('/admin_pro/api/ticket/update', { method: 'POST', token: relief, body: { id: TID, status: 'done' } })).status === 400, 'unknown status -> 400');
[st, tk] = await J(req('/admin_pro/api/ticket/update', { method: 'POST', token: relief, body: { id: TID, status: 'resolved' } }));
ok(st === 200 && tk.ticket.status === 'resolved' && tk.mailed === 'mail-not-configured' && !tk.ticket.resolvedEmailSent, 'resolved without mail setup: saved, owner told no email went');
[st, tk] = await J(req('/admin_pro/api/ticket/update', { method: 'POST', token: relief, body: { id: TID, status: 'resolved' } }));
ok(st === 200 && tk.unchanged === true, 'same status again: unchanged');
const { resolvedEmail } = await import('../admin.js');
const fr = resolvedEmail(ticket);
const en = resolvedEmail({ ...ticket, lang: 'en', issue: 'other', issueOther: 'Battery' });
ok(fr.subject.includes(TID) && /résolu/.test(fr.text) && /réessayez/.test(fr.text) && /n’hésitez pas/.test(fr.text), 'resolved email in French: solved, try again, contact us');
ok(/has been solved/.test(en.text) && /try again/.test(en.text) && /don’t hesitate to contact us/.test(en.text) && en.text.includes('"Battery"'), 'resolved email in English, with the customer’s own issue');
{
  // Someone else saves the ticket between our read and our write: 409, and no customer email.
  const realGet = env.SITE.get.bind(env.SITE);
  let raced = false;
  env.SITE.get = async (k, ...a) => {
    const o = await realGet(k, ...a);
    if (!raced && k.endsWith(`${TID}.json`)) { raced = true; await env.SITE.put(k, JSON.stringify({ ...ticket, status: 'open' })); }
    return o;
  };
  const r = await req('/admin_pro/api/ticket/update', { method: 'POST', token: relief, body: { id: TID, status: 'closed' } });
  env.SITE.get = realGet;
  ok(r.status === 409 && (await r.json()).error === 'changed-meanwhile', 'ticket changed meanwhile -> 409, nothing sent twice');
}
{
  // A campaign that another tab is already sending can't be sent again at the same time.
  const id = 'c0ffee00-0000-4000-8000-000000000001';
  await env.SITE.put(`.admin/news/${id}.json`, JSON.stringify({ id, kind: 'service', subject: 'x', body: 'y', created: new Date().toISOString(), sent: [], bounced: [], done: false, sending: new Date().toISOString() }));
  const saved = { SMTP_USER: env.SMTP_USER, SMTP_PASSWORD: env.SMTP_PASSWORD, STRIPE_SECRET_KEY: env.STRIPE_SECRET_KEY };
  Object.assign(env, { SMTP_USER: 'info@offgridsure.com', SMTP_PASSWORD: 'p', STRIPE_SECRET_KEY: env.STRIPE_SECRET_KEY ?? 'sk_test_x' });
  const r = await req('/admin_pro/api/news/send', { method: 'POST', token: relief, body: { id } });
  Object.assign(env, saved);
  ok(r.status === 409 && (await r.json()).error === 'already-sending', 'campaign already being sent -> 409');
}
[st, tk] = await J(req('/admin_pro/api/ticket/delete', { method: 'POST', token: relief, body: { id: TID } }));
ok(st === 200 && !store.has(`site:.support/tickets/${TID}.json`), 'ticket deleted');

// ---------- analytics ----------
let [aStatus, aBody] = await J(req('/admin_pro/api/analytics?days=7&tz=300', { token: relief }));
ok(aStatus === 200 && aBody.usage.configured === false && aBody.sales.daily, 'analytics without token: sales only');
ok((await req('/admin_pro/api/analytics?days=12', { token: relief })).status === 400, 'odd period -> 400');
env.CF_ACCOUNT_ID = 'acct'; env.CF_ANALYTICS_TOKEN = 'cf-token';
[aStatus, aBody] = await J(req('/admin_pro/api/analytics?days=7&tz=0', { token: relief }));
const us = aBody.usage;
ok(aStatus === 200 && us.configured && us.days.length === 7 && us.totals.visit === 13 && us.totals.page === 14 && us.totals.download === 3, 'visits = page/app loads that start a visit');
ok(us.byPlan['2'] === 2 && us.byPlan.free === 1 && us.states[0].label === 'Maryland', 'downloads per plan and per state');
ok(us.visitsFrom.countries[0].label === 'United States' && us.visitsFrom.usStates[0].label === 'Maryland' && us.visitsFrom.devices.length === 2, 'visits by country, US state, device');
ok(us.recentDownloads[0].where === 'Maryland, US' && us.recentDownloads[0].plan === '2' && us.recentDownloads[0].t.endsWith('Z'), 'latest downloads with time, plan and place');
ok(statsQueries.every((q) => q.includes('offgridsure_stats') && !/blob9|ip/i.test(q.replace(/INTERVAL/g, ''))), 'queries only the anonymous dataset');
const [lvS, lv] = await J(req('/admin_pro/api/live', { token: relief }));
ok(lvS === 200 && lv.minutes.length === 30 && lv.now.views === 7 && lv.now.visits === 5 && lv.now.actions === 1, 'live: last 5 minutes views, visits, actions');
ok(lv.places[0].label === 'Florida, US' && lv.places[1].label === 'Canada' && lv.devices.length === 2, 'live: where and which devices right now');
ok(lv.feed[0].detail === 'Maryland' && lv.feed[0].where === 'Maryland, US' && lv.feed[0].t === '2026-12-03T10:00:00.000Z', 'live: latest activity feed');
env.CF_ANALYTICS_TOKEN = 'wrong'; statsQueries.length = 0;
[aStatus, aBody] = await J(req('/admin_pro/api/analytics?days=30&tz=0', { token: relief }));
ok(aStatus === 200 && aBody.usage.error === 'stats-token-refused', 'refused token reported, page still loads');
ok((await J(req('/admin_pro/api/live', { token: relief })))[1].error === 'stats-token-refused', 'live: refused token reported');
delete env.CF_ANALYTICS_TOKEN;
ok((await J(req('/admin_pro/api/live', { token: relief })))[1].configured === false, 'live: not configured without token');

// ---------- announcement ----------
token = GOOD;
let [sa, a] = await J(req('/admin_pro/api/announcement', { method: 'POST', body: { en: 'New maps for Texas', fr: 'Nouvelles cartes du Texas', level: 'info' } }));
ok(sa === 200 && a.announcement.en === 'New maps for Texas', 'announcement saved');
const pub = await worker.fetch(new Request(ORIGIN + '/api/announcement'), env);
const pubBody = await pub.json();
ok(pub.status === 200 && pubBody.fr === 'Nouvelles cartes du Texas' && Object.keys(pubBody).sort().join() === 'en,fr,level,updatedAt', 'public /api/announcement');
ok((await req('/admin_pro/api/announcement', { method: 'POST', body: { en: 'x'.repeat(281) } })).status === 400, 'announcement too long -> 400');
ok((await req('/admin_pro/api/announcement', { method: 'POST', body: { en: '', fr: '' } })).status === 400, 'empty announcement -> 400');
[sa, a] = await J(req('/admin_pro/api/announcement', { method: 'POST', body: { clear: true } }));
ok(sa === 200 && JSON.stringify(await (await worker.fetch(new Request(ORIGIN + '/api/announcement'), env)).json()) === '{}', 'announcement cleared');

// ---------- audit log ----------
const [sg, g] = await J(req('/admin_pro/api/audit'));
const actions = g.entries.map((e) => e.action);
ok(sg === 200 && g.entries[0].action === 'announcement.clear' && g.entries.every((e) => ['owner@example.com', 'ops@example.com', 'relief@example.com'].includes(e.email) && e.t && e.target), 'audit newest first with time/email/target');
for (const want of ['license.update', 'comp.create', 'disaster.unlock', 'disaster.end', 'payments.set', 'announcement.set', 'announcement.clear']) ok(actions.includes(want), `audited: ${want}`);
const month = new Date().toISOString().slice(0, 7);
ok(store.has(`site:.admin/audit/${month}.jsonl`) && store.get(`site:.admin/audit/${month}.jsonl`).v.trim().split('\n').length === g.entries.length, 'audit stored as monthly jsonl');
ok(g.entries.find((e) => e.action === 'license.update' && e.detail?.reason === 'chargeback'), 'audit keeps the reason');

// ---------- rate limit, errors ----------
const other = jwt({ email: 'partner@example.com' });
let codes = [];
for (let i = 0; i < 21; i++) codes.push((await req('/admin_pro/api/comp', { method: 'POST', body: { tier: 1 }, token: other })).status);
ok(codes.slice(0, 20).every((s) => s === 200) && codes[20] === 429, 'writes rate limited per admin (20/min)');
ok((await req('/admin_pro/api/me', { token: other })).status === 200, 'reads still allowed when writes are limited');
env.STRIPE_SECRET_KEY = 'sk_live_wrong';
const [se, be] = await J(req('/admin_pro/api/license?q=pi_today00001'));
ok(se === 500 && be.error === 'server-error' && !JSON.stringify(be).includes('bad key'), 'Stripe errors not echoed');
