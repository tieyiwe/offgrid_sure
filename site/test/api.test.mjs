// Local test for site/api.js: node site/test/api.test.mjs (every line must print ok).
import { handleApi } from '../api.js';
import { createHmac } from 'node:crypto';
const store = new Map();
const bucket = (prefix) => ({
  async get(key, opts = {}) {
    const v = store.get(prefix + key); if (v === undefined) return null;
    const bytes = new TextEncoder().encode(v); let body = bytes, range;
    const r = opts.range?.get?.('Range'); if (r) { const [a] = r.replace('bytes=', '').split('-'); range = { offset: +a, length: bytes.length - a }; body = bytes.slice(+a); }
    return { body: new Blob([body]).stream(), size: bytes.length, range, httpEtag: '"e"', json: async () => JSON.parse(v), writeHttpMetadata() {} };
  },
  async put(key, v) { store.set(prefix + key, v); },
});
const env = { SITE: bucket('site:'), PACKS: bucket('packs:'), PAYMENTS: 'on', PRICE_TIER1: 'price_1', PRICE_TIER2: 'price_2', PRICE_TIER3: 'price_3',
  STRIPE_SECRET_KEY: 'sk_test_x', STRIPE_WEBHOOK_SECRET: 'whsec_x', LICENSE_SECRET: 'secret' };
store.set('packs:us-md/map.pmtiles', 'MARYLANDTILES'); store.set('packs:us-tx/map.pmtiles', 'TEXAS'); store.set('packs:us-md/manifest.json', '{}');
let sessions = {}; let lastParams;
globalThis.fetch = async (url, init) => {
  const u = new URL(url);
  if (u.pathname === '/v1/checkout/sessions' && init.method === 'POST') {
    lastParams = Object.fromEntries(new URLSearchParams(init.body.toString()));
    const id = 'cs_test_abcdefghijkl'; sessions[id] = { status: 'complete', payment_status: 'paid', metadata: { code: lastParams['metadata[code]'], tier: lastParams['metadata[tier]'] } };
    return Response.json({ url: 'https://checkout.stripe.com/c/pay/x' });
  }
  if (u.pathname.startsWith('/v1/checkout/sessions/')) return Response.json(sessions[u.pathname.split('/').pop()]);
  if (u.pathname === '/v1/payment_intents/pi_1') return Response.json({ metadata: { code: lastParams['metadata[code]'], tier: '1' } });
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
const [s2, b2] = await j(await call('/api/license', { session: 'cs_test_abcdefghijkl' }));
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
ok((await call('/api/assign', { token: b3.token, state: 'us-tx' })).status === 409, '1-map plan full');
ok((await call('/packs/us-tx/map.pmtiles', null, { Authorization: 'Bearer ' + b3.token }, 'GET')).status === 403, 'other state blocked');
const forged = b3.token.split('.')[0].slice(0, -2) + 'xx.' + b3.token.split('.')[1];
ok((await call('/packs/us-md/map.pmtiles', null, { Authorization: 'Bearer ' + forged }, 'GET')).status === 401, 'forged license rejected');
const [s4, b4] = await j(await call('/api/restore', { code }));
ok(s4 === 200 && b4.token, 'restore by code');
ok((await call('/api/restore', { code: 'AAAA-AAAA-AAA' })).status === 400, 'bad code format');
ok((await call('/packs/us-md/..%2f..%2fsite:x', null, {}, 'GET')).status === 404, 'encoded traversal 404');
// webhook
const ev = JSON.stringify({ type: 'charge.refunded', data: { object: { payment_intent: 'pi_1', amount: 999, amount_refunded: 999 } } });
ok((await call('/api/webhook', ev, { 'Stripe-Signature': 't=1,v1=00' })).status === 400, 'bad webhook signature');
const t = Math.floor(Date.now() / 1000);
const sig = createHmac('sha256', 'whsec_x').update(`${t}.${ev}`).digest('hex');
ok((await call('/api/webhook', ev, { 'Stripe-Signature': `t=${t},v1=${sig}` })).status === 200, 'webhook accepted');
ok((await call('/packs/us-md/map.pmtiles', null, { Authorization: 'Bearer ' + b3.token }, 'GET')).status === 403, 'refund revokes downloads');
ok((await call('/api/restore', { code })).status === 403, 'refunded code cannot restore');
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
