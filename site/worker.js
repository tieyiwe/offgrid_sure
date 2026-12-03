/**
 * OffgridSure website + web app, served from the R2 bucket `offgridsure-site` (binding SITE).
 * No cookies and no logging. Anonymous counts only (site/stats.js): page views, app loads, map
 * downloads per state; nothing about the visitor (no IP, device id, location or user agent).
 *   /            landing page          /privacy, /terms   legal pages (privacy.html, terms.html)
 *   /guides, /faq, /<guide>            static content pages (<slug>.html)
 *   /robots.txt, /sitemap.xml, /llms.txt, /llms-full.txt   crawler and AI-assistant files
 *   /app/...     the installable app   (unknown /app/ paths fall back to the app shell)
 *   /api/..., /packs/...   paid maps: Stripe checkout, licenses, map downloads (api.js)
 *   /admin_pro...owner admin behind Cloudflare Access + JWT check (admin.js, see ADMIN.md)
 */
import { handleApi, preconditionStatus } from './api.js';
import { adminHosts, handleAdmin, isAdminPath } from './admin.js';
import { track } from './stats.js';

const PACKS_ORIGIN = 'https://packs.offgridsure.com';

const SECURITY = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'interest-cohort=()',
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
  'X-Frame-Options': 'DENY',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Content-Security-Policy':
    "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self' 'wasm-unsafe-eval'; " +
    `worker-src 'self' blob:; connect-src 'self' ${PACKS_ORIGIN}; object-src 'none'; base-uri 'self'; form-action 'none'; ` +
    "frame-ancestors 'none'; upgrade-insecure-requests",
};
/** Longest path we bother looking up (real ones are < 100 chars). */
const MAX_PATH = 256;

const TYPES = {
  html: 'text/html; charset=utf-8', css: 'text/css; charset=utf-8', js: 'text/javascript; charset=utf-8',
  mjs: 'text/javascript; charset=utf-8', json: 'application/json', webmanifest: 'application/manifest+json',
  svg: 'image/svg+xml', png: 'image/png', webp: 'image/webp', jpg: 'image/jpeg', ico: 'image/x-icon',
  woff2: 'font/woff2', wasm: 'application/wasm', pbf: 'application/x-protobuf', txt: 'text/plain; charset=utf-8', xml: 'application/xml; charset=utf-8',
};

/** The app shell and service worker must always be revalidated so updates reach phones. */
function cacheControl(key) {
  if (key.startsWith('app/assets/')) return 'public, max-age=31536000, immutable';
  if (/(^|\/)(index\.html|sw\.js|manifest\.webmanifest)$/.test(key) || key.endsWith('.html')) return 'no-cache';
  return 'public, max-age=3600';
}

/** Object keys to try for a URL path, in order. */
function candidates(path) {
  if (path.length > MAX_PATH) return [];
  let p;
  try {
    p = decodeURIComponent(path).replace(/^\/+/, '');
  } catch {
    return []; // malformed %-encoding
  }
  // Only plain relative paths: no parent dirs, backslashes, control characters or hidden files.
  if (/(^|\/)\.|\\|[\u0000-\u001f]/.test(p)) return [];
  if (p === '' ) return ['index.html'];
  if (p.endsWith('/')) return [p + 'index.html'];
  return /\.[a-z0-9]+$/i.test(p) ? [p] : [p + '.html', p + '/index.html'];
}

async function serve(env, request, key, status = 200) {
  const obj = await env.SITE.get(key, { onlyIf: request.headers });
  if (!obj) return null;
  const headers = new Headers(SECURITY);
  headers.set('Content-Type', TYPES[key.split('.').pop().toLowerCase()] ?? 'application/octet-stream');
  headers.set('Cache-Control', cacheControl(key));
  headers.set('ETag', obj.httpEtag);
  // onlyIf matched (If-None-Match): R2 returns metadata without a body.
  if (!('body' in obj) || obj.body === undefined) return new Response(null, { status: preconditionStatus(request), headers });
  return new Response(request.method === 'HEAD' ? null : obj.body, { status, headers });
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    let res;
    try {
      res = await route(request, env, url, ctx);
    } catch {
      // Never Cloudflare's bare error page: a plain 500 with the usual security headers, no details.
      res = new Response(JSON.stringify({ error: 'server-error' }), { status: 500, headers: { ...SECURITY, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
    }
    if (url.hostname === 'offgridsure.com' && !isAdminPath(url.pathname)) track(env, request, url, res.status);
    return res;
  },
};

/** Routes one request (the counting happens in fetch above, after the response is known). */
async function route(request, env, url, ctx) {
  // The admin's own host (admin.offgridsure.com) serves the admin and nothing else.
  if (url.hostname !== 'offgridsure.com' && url.hostname === env.ADMIN_HOST) {
    if (url.pathname === '/') return Response.redirect(`${url.origin}/admin_pro/`, 302);
    return isAdminPath(url.pathname) ? handleAdmin(request, env, url) : new Response('Not found', { status: 404, headers: SECURITY });
  }
  if (url.hostname === 'offgridsure.com') {
    if (isAdminPath(url.pathname)) {
      // Once moved to its own host, the public site has no admin at all (not even a redirect).
      return adminHosts(env).includes('offgridsure.com') ? handleAdmin(request, env, url) : new Response('Not found', { status: 404, headers: SECURITY });
    }
    const api = await handleApi(request, env, url, SECURITY, ctx);
    if (api) return api;
  }
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response('Method not allowed', { status: 405, headers: { Allow: 'GET, HEAD', ...SECURITY } });
  }
  if (url.hostname !== 'offgridsure.com' && url.hostname !== 'www.offgridsure.com') return new Response('Not found', { status: 404 });
  if (url.hostname === 'www.offgridsure.com') return Response.redirect(`https://offgridsure.com${url.pathname}${url.search}`, 301);
  if (url.pathname === '/app') return Response.redirect(`${url.origin}/app/`, 301);

  for (const key of candidates(url.pathname)) {
    const res = await serve(env, request, key);
    if (res) return res;
  }
  // Inside the app, unknown paths load the app shell; elsewhere, the site's 404 page.
  if (url.pathname.startsWith('/app/')) return (await serve(env, request, 'app/index.html')) ?? new Response('Not found', { status: 404 });
  return (await serve(env, new Request(request.url), '404.html', 404)) ?? new Response('Not found', { status: 404 });
}
