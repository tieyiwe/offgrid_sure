/**
 * In-app "Contact support": POST /api/support stores a ticket for the owner's admin and emails
 * the owner a short notice.
 *
 *   POST /api/support { email, issue, issueOther?, message, lang?, app? } -> { ok: true, id }
 *
 * Privacy: we keep only what the customer typed (their email, the issue and their message) and
 * a few app facts needed to help (app version, installed state maps, payments on/off, restore
 * code if this phone has a plan). Never their location or a device id. Tickets live in R2 under
 * `.support/tickets/<id>.json` (dot-folders are never served by the website); the admin
 * (site/admin.js) reads and updates them. Record schema, shared with the admin:
 *   { id, created, updated, status: 'new', email, issue, issueOther?, message, lang, app,
 *     history: [{ t, by: 'customer', action: 'created' }] }
 */
import { CODE_RE, STATE_RE, limited, readJson } from './api.js';
import { mailReady, sendMail } from './mail.js';

const TICKET_PREFIX = '.support/tickets/';
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // same as restore codes: no 0/O, 1/I/L
/** The admin's tickets tab, on the admin's own host once it has moved (admin.js adminHosts). */
const adminUrl = (env) => `https://${/^[a-z0-9.-]+\.offgridsure\.com$/.test(env.ADMIN_HOST ?? '') ? env.ADMIN_HOST : 'offgridsure.com'}/admin_pro#tickets`;

/** Issues the app offers, with the owner-facing label (keep in step with site/admin.js ISSUES). */
export const ISSUES = {
  download: 'Map won’t download',
  restore: 'Restore code doesn’t work',
  payment: 'Paid but no maps / payment problem',
  phones: 'Moving to a new phone / too many phones',
  search: 'Can’t find an address',
  gps: 'My location is wrong',
  route: 'Directions problem',
  offline: 'App doesn’t work offline',
  other: 'Other',
};

export const MAX_WORDS = 175;
export const MAX_CHARS = 1500;
const EMAIL_RE = /^[A-Za-z0-9._%+'-]{1,64}@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}$/;
const MAX_MAPS = 60;

/** Words in a message: runs of non-space characters (same rule as the app's counter). */
export const countWords = (s) => s.split(/\s+/).filter(Boolean).length;

/** Removes control characters (keeps line breaks and tabs) and trims. */
const clean = (s) => s.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim();

class BadInput extends Error {}
const need = (cond, code) => { if (!cond) throw new BadInput(code); };

/** The app facts a ticket may carry; anything else is refused. */
function appInfo(app) {
  if (app === undefined || app === null) return {};
  need(typeof app === 'object' && !Array.isArray(app), 'bad-app');
  const out = {};
  if (app.version !== undefined) {
    need(typeof app.version === 'string' && app.version.length <= 40 && !/[\u0000-\u001f]/.test(app.version), 'bad-app');
    out.version = app.version;
  }
  if (app.maps !== undefined) {
    need(Array.isArray(app.maps) && app.maps.length <= MAX_MAPS && app.maps.every((m) => typeof m === 'string' && STATE_RE.test(m)), 'bad-app');
    out.maps = [...new Set(app.maps)];
  }
  if (app.payments !== undefined) {
    need(app.payments === 'on' || app.payments === 'off', 'bad-app');
    out.payments = app.payments;
  }
  if (app.code !== undefined) {
    need(typeof app.code === 'string' && CODE_RE.test(app.code), 'bad-app');
    out.code = app.code;
  }
  return out;
}

/** Checks the form and returns the ticket fields, or throws BadInput with an error code. */
export function validate(body) {
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  need(email.length <= 254 && EMAIL_RE.test(email), 'bad-email');
  need(typeof body.issue === 'string' && Object.hasOwn(ISSUES, body.issue), 'bad-issue');
  const issue = body.issue;
  let issueOther;
  if (issue === 'other') {
    issueOther = typeof body.issueOther === 'string' ? clean(body.issueOther).replace(/\s+/g, ' ') : '';
    need(issueOther.length >= 1 && issueOther.length <= 80, 'bad-other');
  }
  need(typeof body.message === 'string', 'bad-message');
  const message = clean(body.message);
  need(message.length >= 1, 'bad-message');
  need(message.length <= MAX_CHARS && countWords(message) <= MAX_WORDS, 'too-long');
  const lang = body.lang === undefined ? 'en' : body.lang;
  need(lang === 'en' || lang === 'fr', 'bad-lang');
  return { email, issue, ...(issueOther ? { issueOther } : {}), message, lang, app: appInfo(body.app) };
}

/** T-YYYYMMDD-XXXX: the UTC day, then 4 characters from the restore-code alphabet. */
export function newTicketId(now = new Date()) {
  const day = now.toISOString().slice(0, 10).replace(/-/g, '');
  const tail = [...crypto.getRandomValues(new Uint8Array(4))].map((b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('');
  return `T-${day}-${tail}`;
}

const b64 = (s) => btoa(String.fromCharCode(...new TextEncoder().encode(s)));
const encodeWord = (s) => (/^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${b64(s)}?=`);

/** The owner's notice: plain text (base64, UTF-8); Reply-To is the customer, so a reply answers them. */
export function buildNotice(env, t) {
  const lines = [
    `New support ticket ${t.id}`,
    '',
    `From: ${t.email}`,
    `Issue: ${ISSUES[t.issue]}${t.issueOther ? `: ${t.issueOther}` : ''}`,
    `Language: ${t.lang}`,
    `Created: ${t.created}`,
    ...(t.app.version ? [`App version: ${t.app.version}`] : []),
    ...(t.app.maps ? [`Maps on the phone: ${t.app.maps.join(', ') || 'none'}`] : []),
    ...(t.app.payments ? [`Payments: ${t.app.payments}`] : []),
    ...(t.app.code ? [`Restore code: ${t.app.code}`] : []),
    '',
    'Message:',
    t.message,
    '',
    `Open it in the admin: ${adminUrl(env)}`,
    'Reply to this email to answer the customer.',
  ];
  const headers = [
    `From: OffgridSure <${env.SMTP_USER}>`,
    `To: <${env.SMTP_USER}>`,
    `Reply-To: <${t.email}>`,
    `Subject: ${encodeWord(`New support ticket ${t.id}: ${ISSUES[t.issue]}`)}`,
    `Date: ${new Date().toUTCString()}`,
    `Message-ID: <${crypto.randomUUID()}@offgridsure.com>`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=utf-8',
    'Content-Transfer-Encoding: base64',
  ];
  return `${headers.join('\r\n')}\r\n\r\n${b64(`${lines.join('\n')}\n`.replace(/\n/g, '\r\n')).replace(/.{1,76}/g, '$&\r\n')}`;
}

const reply = (body, status, security) => new Response(JSON.stringify(body), {
  status, headers: { ...security, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
});

/**
 * POST /api/support. `opts.connect` replaces cloudflare:sockets' connect (tests).
 * The owner's email is best effort: the ticket is saved either way.
 */
export async function handleSupport(env, request, security = {}, opts = {}) {
  if (request.method !== 'POST') return reply({ error: 'method-not-allowed' }, 405, security);
  if (!env.SITE) return reply({ error: 'not-configured' }, 503, security);
  let fields;
  try {
    fields = validate(await readJson(request, 8192));
  } catch (err) {
    return reply({ error: err instanceof BadInput ? err.message : 'bad-request' }, 400, security);
  }
  // Each ticket may send an email: limited per network so nobody can flood the inbox. Counted only
  // for valid tickets, so a few typos don't lock someone out of support.
  if (limited(request, 'support', 5)) return reply({ error: 'rate-limited' }, 429, security);
  try {
    const now = new Date();
    const created = now.toISOString();
    let id = newTicketId(now);
    // ~900,000 ids per day: a clash is very unlikely, but never overwrite a ticket.
    for (let i = 0; i < 3 && (await env.SITE.head?.(`${TICKET_PREFIX}${id}.json`)); i++) id = newTicketId(now);
    const ticket = { id, created, updated: created, status: 'new', ...fields, history: [{ t: created, by: 'customer', action: 'created' }] };
    await env.SITE.put(`${TICKET_PREFIX}${id}.json`, JSON.stringify(ticket), {
      httpMetadata: { contentType: 'application/json' },
      customMetadata: { status: 'new', created, issue: ticket.issue, email: ticket.email },
    });
    if (mailReady(env)) {
      // The ticket is in the admin; the email is only a heads-up, sent after replying when possible.
      const notice = sendMail(env, [{ to: env.SMTP_USER, data: buildNotice(env, ticket) }], opts.connect).catch(() => undefined);
      if (opts.waitUntil) opts.waitUntil(notice);
      else await notice;
    }
    return reply({ ok: true, id }, 200, security);
  } catch {
    return reply({ error: 'server-error' }, 500, security);
  }
}
