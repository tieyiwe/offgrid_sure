// Local test for site/api.js: node site/test/api.test.mjs (every line must print ok).
import { handleApi } from '../api.js';
import { createHmac } from 'node:crypto';
const store = new Map();
const bucket = (prefix) => ({
  async get(key, opts = {}) {
    const v = store.get(prefix + key); if (v === undefined) return null;
    const bytes = new TextEncoder().encode(v); let body = bytes, range;
    const r = opts.range?.get?.('Range');
    if (r) {
      // Like R2: "bytes=-N" -> { suffix }, "bytes=A-" -> { offset, length }; A past the end throws.
      const [a, b] = r.replace('bytes=', '').split('-');
      if (a === '') { range = { suffix: +b }; body = bytes.slice(-b); }
      else { if (+a >= bytes.length) throw new Error('range not satisfiable'); range = { offset: +a, length: bytes.length - a }; body = bytes.slice(+a); }
    }
    return { body: new Blob([body]).stream(), size: bytes.length, range, httpEtag: '"e"', json: async () => JSON.parse(v), writeHttpMetadata() {} };
  },
  async put(key, v) { store.set(prefix + key, v); },
  async head(key) { const v = store.get(prefix + key); return v === undefined ? null : { size: new TextEncoder().encode(v).length }; },
});
const env = { SITE: bucket('site:'), PACKS: bucket('packs:'), PAYMENTS: 'on', PRICE_TIER1: 'price_1', PRICE_TIER2: 'price_2', PRICE_TIER3: 'price_3',
  STRIPE_SECRET_KEY: 'sk_test_x', STRIPE_WEBHOOK_SECRET: 'whsec_x', LICENSE_SECRET: 'secret' };
store.set('packs:us-md/map.pmtiles', 'MARYLANDTILES'); store.set('packs:us-tx/map.pmtiles', 'TEXAS'); store.set('packs:us-md/manifest.json', '{}');
let sessions = {}; let lastParams;
const PHONE_A = 'a'.repeat(32), PHONE_B = 'b'.repeat(32), PHONE_C = 'c'.repeat(32), PHONE_D = 'd'.repeat(32), PHONE_E = 'e'.repeat(32);
const receipts = [];
globalThis.fetch = async (url, init) => {
  const u = new URL(url);
  if (u.pathname === '/v1/checkout/sessions' && init.method === 'POST') {
    lastParams = Object.fromEntries(new URLSearchParams(init.body.toString()));
    const id = 'cs_test_abcdefghijkl'; sessions[id] = { status: 'complete', payment_status: 'paid', metadata: { code: lastParams['metadata[code]'], tier: lastParams['metadata[tier]'] } };
    return Response.json({ url: 'https://checkout.stripe.com/c/pay/x' });
  }
  if (u.pathname === '/v1/checkout/sessions' && (init?.method ?? 'GET') === 'GET') {
    const email = u.searchParams.get('customer_details[email]');
    return Response.json({ data: email === 'buyer@example.com' ? [{ payment_status: 'paid', payment_intent: 'pi_1', metadata: { code: lastParams['metadata[code]'] } }] : [] });
  }
  if (u.pathname === '/v1/charges/ch_1') { receipts.push(new URLSearchParams(init.body.toString()).get('receipt_email')); return Response.json({}); }
  if (u.pathname.startsWith('/v1/checkout/sessions/')) return Response.json(sessions[u.pathname.split('/').pop()]);
  if (u.pathname === '/v1/payment_intents/pi_1') return Response.json({ latest_charge: 'ch_1', metadata: { code: lastParams['metadata[code]'], tier: '1' } });
  throw new Error('unexpected ' + url);
};
const SEC = {};
const call = (path, body, headers = {}, method = 'POST') => handleApi(new Request('https://offgridsure.com' + path, { method, headers, body: method === 'POST' ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined }), env, new URL('https://offgridsure.com' + path), SEC);
const j = async (r) => [r.status, await r.json()];
const ok = (c, m) => { if (!c) { console.log('FAIL', m); process.exitCode = 1; } else console.log('ok  ', m); };

ok((await call('/api/checkout', { tier: 9 })).status === 400, 'unknown tier rejected');
const [s1, b1] = await j(await call('/api/checkout', { tier: 1 }));
ok(s1 === 200 && b1.url.startsWith('https://checkout.stripe.com'), 'checkout returns Stripe URL');
ok(/Restore code: [A-Z2-9]{4}-/.test(lastParams['payment_intent_data[description]']), 'restore code on receipt');
ok(lastParams.success_url.includes('{CHECKOUT_SESSION_ID}'), 'success url placeholder');
const code = lastParams['metadata[code]'];
const [s2, b2] = await j(await call('/api/license', { session: 'cs_test_abcdefghijkl', device: PHONE_A, label: 'iPhone · Safari' }));
ok(s2 === 200 && b2.token, 'license after payment');
ok((await call('/api/license', { session: '../etc' })).status === 400, 'bad session id rejected');
const tok = b2.token;
ok((await call('/packs/us-md/map.pmtiles', null, {}, 'GET')).status === 401, 'no license -> 401');
ok((await call('/packs/us-md/manifest.json', null, {}, 'GET')).status === 200, 'manifest public');
ok((await call('/packs/us-md/map.pmtiles', null, { Authorization: 'Bearer ' + tok }, 'GET')).status === 403, 'state not chosen -> 403');
const [s3, b3] = await j(await call('/api/assign', { token: tok, state: 'us-md' }));
ok(s3 === 200 && JSON.parse(Buffer.from(b3.token.split('.')[0], 'base64url')).states.includes('us-md'), 'assign MD');
const r = await call('/packs/us-md/map.pmtiles', null, { Authorization: 'Bearer ' + b3.token, Range: 'bytes=8-' }, 'GET');
ok(r.status === 206 && (await r.text()) === 'TILES' && r.headers.get('Content-Range') === 'bytes 8-12/13', 'ranged download with license');
const logged = () => JSON.parse(store.get('site:.downloads/' + JSON.parse(Buffer.from(b3.token.split('.')[0], 'base64url')).code + '.json') ?? '[]');
ok(logged().length === 0, 'resumed download (Range mid-file) not logged');
const sfx = await call('/packs/us-md/map.pmtiles', null, { Authorization: 'Bearer ' + b3.token, Range: 'bytes=-5' }, 'GET');
ok(sfx.status === 206 && (await sfx.text()) === 'TILES' && sfx.headers.get('Content-Range') === 'bytes 8-12/13' && sfx.headers.get('Content-Length') === '5', 'suffix range (last N bytes) gets the right Content-Range');
const past = await call('/packs/us-md/map.pmtiles', null, { Authorization: 'Bearer ' + b3.token, Range: 'bytes=999-' }, 'GET');
ok(past.status === 416 && past.headers.get('Content-Range') === 'bytes */13', 'range past the end -> 416, not a crash');
ok((await call('/packs/us-md/map.pmtiles', null, { Authorization: 'Bearer ' + b3.token }, 'GET')).status === 200 && logged().length === 1 && logged()[0].state === 'us-md' && logged()[0].t, 'download start logged on the license (time, state, phone)');
ok((await call('/api/assign', { token: b3.token, state: 'us-tx' })).status === 409, '1-map plan full');
ok((await call('/packs/us-tx/map.pmtiles', null, { Authorization: 'Bearer ' + b3.token }, 'GET')).status === 403, 'other state blocked');
const forged = b3.token.split('.')[0].slice(0, -2) + 'xx.' + b3.token.split('.')[1];
ok((await call('/packs/us-md/map.pmtiles', null, { Authorization: 'Bearer ' + forged }, 'GET')).status === 401, 'forged license rejected');
const [s4, b4] = await j(await call('/api/restore', { code, device: PHONE_A }));
ok(s4 === 200 && b4.token, 'restore by code');
ok((await call('/api/restore', { code: 'AAAA-AAAA-AAA' })).status === 400, 'bad code format');
ok((await call('/packs/us-md/..%2f..%2fsite:x', null, {}, 'GET')).status === 404, 'encoded traversal 404');
// webhook
const ev = JSON.stringify({ type: 'charge.refunded', data: { object: { payment_intent: 'pi_1', amount: 999, amount_refunded: 999 } } });
ok((await call('/api/webhook', ev, { 'Stripe-Signature': 't=1,v1=00' })).status === 400, 'bad webhook signature');
const t = Math.floor(Date.now() / 1000);
const sig = createHmac('sha256', 'whsec_x').update(`${t}.${ev}`).digest('hex');
ok((await call('/api/webhook', ev, { 'Stripe-Signature': `t=${t},v1=${'0'.repeat(64)}` })).status === 400, 'wrong v1 rejected');
// While a signing secret is rolled, Stripe sends one v1 per secret: any match is enough.
ok((await call('/api/webhook', ev, { 'Stripe-Signature': `t=${t},v1=${sig},v1=${'0'.repeat(64)}` })).status === 200, 'webhook accepted (rolled secret, ours first)');
ok((await call('/api/webhook', ev, { 'Stripe-Signature': `t=${t},v1=${sig}` })).status === 200, 'webhook accepted');
ok((await call('/packs/us-md/map.pmtiles', null, { Authorization: 'Bearer ' + b3.token }, 'GET')).status === 403, 'refund revokes downloads');
ok((await call('/api/restore', { code, device: PHONE_A })).status === 403, 'refunded code cannot restore');
env.PAYMENTS = 'off';
ok((await call('/packs/us-tx/map.pmtiles', null, {}, 'GET')).status === 200, 'payments off: free download');
// Owner settings in .admin/config.json (written by the admin): payments switch, disaster unlock, announcement.
const { setConfigCache } = await import('../api.js');
setConfigCache({ payments: 'on' });
ok((await call('/packs/us-tx/map.pmtiles', null, {}, 'GET')).status === 401, 'config payments=on overrides PAYMENTS=off');
setConfigCache({ payments: 'on', disasterUnlock: { 'us-tx': new Date(Date.now() + 86400000).toISOString(), 'us-md': new Date(Date.now() - 1000).toISOString() } });
ok((await call('/packs/us-tx/map.pmtiles', null, {}, 'GET')).status === 200, 'disaster unlock: free download');
ok((await call('/packs/us-md/map.pmtiles', null, {}, 'GET')).status === 401, 'expired disaster unlock: license needed');
env.PAYMENTS = 'on'; setConfigCache({ payments: 'off' });
ok((await call('/packs/us-md/map.pmtiles', null, {}, 'GET')).status === 200, 'config payments=off overrides PAYMENTS=on');
setConfigCache({});
ok((await call('/packs/us-md/map.pmtiles', null, {}, 'GET')).status === 401, 'no override: PAYMENTS var used');
const [sa, ba] = await j(await call('/api/announcement', null, {}, 'GET'));
ok(sa === 200 && JSON.stringify(ba) === '{}', 'no announcement -> {}');
setConfigCache({ announcement: { en: 'Hello', fr: 'Bonjour', level: 'warning', updatedAt: '2026-12-01T00:00:00Z' } });
const ra = await call('/api/announcement', null, {}, 'GET');
const bA = await ra.json();
ok(bA.en === 'Hello' && bA.fr === 'Bonjour' && bA.level === 'warning' && ra.headers.get('Access-Control-Allow-Origin') === '*', 'announcement served publicly');
ok((await call('/api/announcement', {})).status === 404, 'announcement is GET only');
ok(store.get('site:.licenses/' + code + '.json') && true, 'license record still stored');

// ---- phone slots, swaps, lost code ----
const [, c2] = await j(await call('/api/checkout', { tier: 1 }));
const code2 = lastParams['metadata[code]'];
sessions['cs_test_second12345'] = { status: 'complete', payment_status: 'paid', metadata: { code: code2, tier: '1' } };
const [l1, t1] = await j(await call('/api/license', { session: 'cs_test_second12345', device: PHONE_A, label: 'iPhone' }));
ok(l1 === 200, 'phone A activates Essential (1 phone)');
ok((await call('/api/license', { session: 'cs_test_second12345', device: PHONE_A, label: 'iPhone' })).status === 200, 'claim retried in the first hour (answer lost): no swap used');
ok((await call('/api/license', { session: 'cs_test_second12345' })).status === 400, 'no device id rejected');
const [l2, full] = await j(await call('/api/restore', { code: code2, device: PHONE_B, label: 'Android' }));
ok(l2 === 409 && full.error === 'devices-full' && full.devices.length === 1 && full.devices[0].label === 'iPhone' && full.devices[0].id.length === 8, 'second phone: slots full, lists phones (short ids only)');
const [l3, t3] = await j(await call('/api/restore', { code: code2, device: PHONE_B, replace: full.devices[0].id }));
ok(l3 === 200, 'reinstall: replaces old phone');
const [, tA] = [0, t1.token];
await call('/api/assign', { token: t3.token, state: 'us-md' });
ok((await call('/packs/us-md/map.pmtiles', null, { Authorization: 'Bearer ' + tA }, 'GET')).status === 403, 'replaced phone can no longer download');
ok((await call('/api/assign', { token: tA, state: 'us-md' })).status === 403, 'replaced phone cannot claim states');
let r4 = await j(await call('/api/restore', { code: code2, device: PHONE_C }));
r4 = await j(await call('/api/restore', { code: code2, device: PHONE_C, replace: r4[1].devices[0].id }));
let r5 = await j(await call('/api/restore', { code: code2, device: PHONE_D }));
r5 = await j(await call('/api/restore', { code: code2, device: PHONE_D, replace: r5[1].devices[0].id }));
ok(r4[0] === 200 && r5[0] === 200, '2nd and 3rd swaps allowed');
let r6 = await j(await call('/api/restore', { code: code2, device: PHONE_E }));
r6 = await j(await call('/api/restore', { code: code2, device: PHONE_E, replace: r6[1].devices[0].id }));
ok(r6[0] === 429 && r6[1].error === 'swap-limit' && r6[1].retryAt > Date.now(), '4th swap in 30 days refused (sharing stops)');
const genOf = (token) => JSON.parse(Buffer.from(token.split('.')[0], 'base64url').toString()).gen;
const [r7, t7] = await j(await call('/api/restore', { code: code2, device: PHONE_D, gen: genOf(r5[1].token) }));
ok(r7 === 200, 'current phone restores again (with its key generation) without using a swap');
ok(genOf(t7.token) === genOf(r5[1].token) + 1, 'each new key moves the phone to a new generation');
ok((await call('/packs/us-md/map.pmtiles', null, { Authorization: 'Bearer ' + r5[1].token }, 'GET')).status === 403, 'the older key of the same phone no longer downloads');
const [r8, b8] = await j(await call('/api/restore', { code: code2, device: PHONE_D }));
ok(r8 === 429 && b8.error === 'swap-limit', 'same phone id without its current key (a copy) needs a swap');
// refresh: a copy of a phone's data (same id, same key) is shut out once the real phone refreshes
const [g1, tf1] = await j(await call('/api/refresh', { token: t7.token }));
ok(g1 === 200 && genOf(tf1.token) === genOf(t7.token) + 1, 'refresh gives a newer key');
ok((await call('/api/refresh', { token: t7.token })).status === 403, 'the copy holding the old key cannot refresh');
ok((await call('/api/assign', { token: t7.token, state: 'us-md' })).status === 403, 'the copy cannot claim states');
ok((await call('/packs/us-md/map.pmtiles', null, { Authorization: 'Bearer ' + tf1.token }, 'GET')).status === 200, 'the phone with the newest key downloads');
ok((await call('/api/refresh', { token: 'x.y' })).status === 401, 'refresh with a forged key -> 401');
// expiry: keys run out after 14 days, and refresh still works (maps already on the phone are untouched)
const realNow = Date.now;
Date.now = () => realNow() + 15 * 86_400_000;
const exp = await j(await call('/packs/us-md/map.pmtiles', null, { Authorization: 'Bearer ' + tf1.token }, 'GET'));
ok(exp[0] === 401, 'an expired key does not download');
ok((await call('/api/assign', { token: tf1.token, state: 'us-md' })).status === 401, 'an expired key cannot claim states');
const [g2, tf2] = await j(await call('/api/refresh', { token: tf1.token }));
ok(g2 === 200 && (await call('/packs/us-md/map.pmtiles', null, { Authorization: 'Bearer ' + tf2.token }, 'GET')).status === 200, 'an expired key refreshes, and the new one downloads');
Date.now = realNow;
// lost code
ok((await call('/api/find-code', { email: 'nope' })).status === 400, 'bad email rejected');
const [f1, fb1] = await j(await call('/api/find-code', { email: 'Buyer@Example.com' }));
ok(f1 === 200 && fb1.ok && receipts.join(',') === ',buyer@example.com', 'receipt re-sent to the buyer email');
const [f2, fb2] = await j(await call('/api/find-code', { email: 'stranger@example.com' }));
ok(f2 === 200 && fb2.ok && receipts.length === 2, 'unknown email: same answer, nothing sent');
let tooMany = 0;
for (let i = 0; i < 6; i++) if ((await call('/api/find-code', { email: 'x@example.com' }, { 'CF-Connecting-IP': '9.9.9.9' })).status === 429) tooMany++;
ok(tooMany >= 1, 'lost-code requests rate limited');
// bad bodies are client errors, not crashes
for (const body of ['null', '[]', '42', '{not json']) {
  const r = await call('/api/checkout', body, { 'CF-Connecting-IP': '7.7.7.7' });
  ok(r.status === 400, `checkout with body ${body} -> 400`);
}
let checkoutLimited = 0;
for (let i = 0; i < 22; i++) if ((await call('/api/checkout', { tier: 1 }, { 'CF-Connecting-IP': '8.8.8.8' })).status === 429) checkoutLimited++;
ok(checkoutLimited >= 1, 'checkout rate limited per network');

// Oversized bodies are refused before being buffered (a 100 MB body must not exhaust the isolate).
ok((await call('/api/restore', 'x'.repeat(5000))).status === 400, 'body over 4 KB -> 400');
ok((await call('/api/webhook', 'x'.repeat(1_000_001), { 'Stripe-Signature': 't=1,v1=00' })).status === 400, 'webhook body over 1 MB -> 400');
