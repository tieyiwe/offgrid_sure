// Local test for site/stats.js (anonymous counts): node site/test/stats.test.mjs (every line must print ok).
import { deviceOf, eventFor, markPlan, pointFor, track } from '../stats.js';

const ok = (c, m) => { if (!c) { console.log('FAIL', m); process.exitCode = 1; } else console.log('ok  ', m); };
const BROWSER = { 'User-Agent': 'Mozilla/5.0 (iPhone) Safari', 'Sec-Fetch-Dest': 'document', Accept: 'text/html' };
const ev = (path, { method = 'GET', headers = BROWSER, status = 200 } = {}) => {
  const url = new URL(`https://offgridsure.com${path}`);
  return eventFor(new Request(url, { method, headers }), url, status);
};
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

ok(same(ev('/'), ['page', '/']), 'home page counted');
ok(same(ev('/faq'), ['page', '/faq']), 'page counted by path');
ok(same(ev('/faq.html'), ['page', '/faq']), '.html and clean path are the same page');
ok(same(ev('/faq', { status: 304 }), ['page', '/faq']), 'returning visitor (304) counted');
ok(ev('/faq', { status: 404 }) === null, 'missing page not counted');
ok(ev('/wp-login.php') === null, 'probes not counted');
ok(ev('/styles.css', { headers: { 'User-Agent': 'Mozilla/5.0', 'Sec-Fetch-Dest': 'style' } }) === null, 'stylesheets not counted');
ok(ev('/faq', { headers: { ...BROWSER, 'User-Agent': 'Googlebot/2.1' } }) === null, 'crawlers not counted');
ok(ev('/faq', { headers: { ...BROWSER, 'Sec-Purpose': 'prefetch' } }) === null, 'prefetch not counted');
ok(same(ev('/app/'), ['app', '']), 'app load counted');
ok(ev('/app/assets/index-abc.js', { headers: { 'User-Agent': 'Mozilla/5.0', 'Sec-Fetch-Dest': 'script' } }) === null, 'app files not counted');
ok(same(ev('/packs/us-md/map.pmtiles', { headers: {} }), ['download', 'us-md']), 'map download counted by state');
ok(same(ev('/packs/us-md/map.pmtiles', { headers: { Range: 'bytes=0-' }, status: 206 }), ['download', 'us-md']), 'download from the start counted');
ok(ev('/packs/us-md/map.pmtiles', { headers: { Range: 'bytes=5000000-' }, status: 206 }) === null, 'resumed download not counted twice');
ok(ev('/packs/us-md/manifest.json', { headers: {} }) === null, 'update checks not counted');
ok(ev('/packs/us-md/map.pmtiles', { headers: {}, status: 401 }) === null, 'refused download not counted');
ok(same(ev('/api/checkout', { method: 'POST', headers: {} }), ['checkout', '']), 'checkout counted');
ok(ev('/api/checkout', { method: 'POST', headers: {}, status: 429 }) === null, 'failed checkout not counted');
ok(same(ev('/api/support', { method: 'POST', headers: {} }), ['support', '']), 'support request counted');

// What is written: only the event and its detail, never anything about the visitor.
const points = [];
const env = { STATS: { writeDataPoint: (p) => points.push(p) } };
const url = new URL('https://offgridsure.com/faq');
track(env, new Request(url, { headers: { ...BROWSER, 'CF-Connecting-IP': '203.0.113.9', Cookie: 'a=b' } }), url, 200);
ok(points.length === 1 && same(points[0], { blobs: ['page', '/faq', '', '', 'phone', 'iOS', '', '1'], doubles: [1], indexes: ['page'] }), 'data point: event, page, device type, OS, visit start');
ok(!JSON.stringify(points).includes('203.0.113.9') && !JSON.stringify(points).includes('Mozilla'), 'no IP or user agent stored');
track({}, new Request(url, { headers: BROWSER }), url, 200);
track({ STATS: { writeDataPoint() { throw new Error('down'); } } }, new Request(url, { headers: BROWSER }), url, 200);
ok(true, 'missing or failing counter never throws');

// Coarse context only.
const withCf = (path, headers, cf) => {
  const u = new URL(`https://offgridsure.com${path}`);
  const r = new Request(u, { headers });
  Object.defineProperty(r, 'cf', { value: cf });
  return [r, u];
};
let [r, u] = withCf('/faq', BROWSER, { country: 'US', regionCode: 'MD', city: 'Baltimore', latitude: '39.29', postalCode: '21201', asn: 7922 });
let p = pointFor(r, u, 200);
ok(p.blobs[2] === 'US' && p.blobs[3] === 'MD', 'country and state kept');
ok(!/Baltimore|39\.29|21201|7922/.test(JSON.stringify(p)), 'city, coordinates, postcode and network never stored');
[r, u] = withCf('/guides', { ...BROWSER, 'Sec-Fetch-Site': 'same-origin' }, {});
ok(pointFor(r, u, 200).blobs[7] === '0', 'click between our own pages is not a new visit');
[r, u] = withCf('/', { ...BROWSER, 'Sec-Fetch-Site': 'cross-site' }, {});
ok(pointFor(r, u, 200).blobs[7] === '1', 'arriving from a search result starts a visit');
[r, u] = withCf('/packs/us-md/map.pmtiles', {}, {});
markPlan(r, 2);
ok(pointFor(r, u, 200).blobs[6] === '2' && pointFor(r, u, 200).blobs[7] === '0', 'download carries its plan');
ok(same(deviceOf('Mozilla/5.0 (Linux; Android 14; Pixel 8) Mobile Safari'), { device: 'phone', os: 'Android' }), 'Android phone');
ok(same(deviceOf('Mozilla/5.0 (Linux; Android 14; SM-X710) Safari'), { device: 'tablet', os: 'Android' }), 'Android tablet');
ok(same(deviceOf('Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)'), { device: 'tablet', os: 'iOS' }), 'iPad');
ok(same(deviceOf('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130'), { device: 'desktop', os: 'Windows' }), 'Windows desktop');
ok(same(deviceOf('Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) Safari'), { device: 'desktop', os: 'macOS' }), 'Mac');
