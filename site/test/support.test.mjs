// Local test for site/support.js: node site/test/support.test.mjs (every line must print ok).
import { countWords, handleSupport } from '../support.js';
import { handleApi } from '../api.js';

const ok = (c, m) => { if (!c) { console.log('FAIL', m); process.exitCode = 1; } else console.log('ok  ', m); };
const store = new Map();
const SITE = {
  async put(k, v, opts) { store.set(k, { v, opts }); },
  async get(k) { const o = store.get(k); return o ? { json: async () => JSON.parse(o.v) } : null; },
  async head(k) { return store.has(k) ? {} : null; },
};
const env = { SITE, SMTP_USER: 'info@offgridsure.com', SMTP_PASSWORD: 'pw' };

/** A fake SMTP server (same protocol steps as site/test/mail.test.mjs); `fail` closes after the greeting. */
function fakeSmtp({ fail = false } = {}) {
  const sent = [];
  let inData = false;
  let pending = '';
  let push;
  let ctrl;
  const readable = new ReadableStream({ start(c) { ctrl = c; push = (s) => c.enqueue(new TextEncoder().encode(s)); push('220 ready\r\n'); } });
  const writable = new WritableStream({
    write(chunk) {
      pending += new TextDecoder().decode(chunk);
      for (;;) {
        if (inData) {
          const end = pending.indexOf('\r\n.\r\n');
          if (end < 0) return;
          sent.push({ data: pending.slice(0, end) });
          pending = pending.slice(end + 5);
          inData = false;
          push('250 queued\r\n');
          continue;
        }
        const nl = pending.indexOf('\r\n');
        if (nl < 0) return;
        const line = pending.slice(0, nl);
        pending = pending.slice(nl + 2);
        sent.push({ cmd: line });
        const n = sent.filter((s) => s.cmd).length;
        if (fail) { ctrl.close(); return; }
        if (line.startsWith('EHLO')) push('250 ok\r\n');
        else if (line === 'AUTH LOGIN' || n === 3) push('334 x\r\n');
        else if (n === 4) push('235 ok\r\n');
        else if (line === 'DATA') { inData = true; push('354 go\r\n'); }
        else if (line === 'QUIT') push('221 bye\r\n');
        else push('250 ok\r\n');
      }
    },
  });
  return { sent, connect: () => ({ readable, writable, close: async () => {} }) };
}

let ip = 0;
const req = (body, { method = 'POST', addr } = {}) => new Request('https://offgridsure.com/api/support', {
  method, headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': addr ?? `10.0.0.${++ip}` },
  body: method === 'POST' ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined,
});
const good = { email: ' Buyer@Example.com ', issue: 'restore', message: 'My code\r\nsays unknown.', lang: 'fr',
  app: { version: '2026.12.03', maps: ['us-md', 'us-va'], payments: 'on', code: 'K7QM-3XRD-9PNA' } };
const post = async (body, opts, conn) => { const r = await handleSupport(env, req(body, opts), {}, { connect: conn }); return [r.status, await r.json()]; };

// a good ticket
const smtp = fakeSmtp();
const [s1, b1] = await post(good, undefined, smtp.connect);
ok(s1 === 200 && b1.ok === true && /^T-\d{8}-[A-HJKMNP-Z2-9]{4}$/.test(b1.id), 'ticket created with a T-YYYYMMDD-XXXX id');
ok(b1.id.slice(2, 10) === new Date().toISOString().slice(0, 10).replace(/-/g, ''), 'id carries the UTC date');
const saved = store.get(`.support/tickets/${b1.id}.json`);
const t = JSON.parse(saved.v);
ok(t.id === b1.id && t.status === 'new' && t.email === 'buyer@example.com' && t.issue === 'restore' && t.lang === 'fr', 'stored fields (email normalized)');
ok(t.message === 'My code\nsays unknown.' && t.created === t.updated && !Number.isNaN(Date.parse(t.created)), 'message cleaned, timestamps ISO');
ok(t.history.length === 1 && t.history[0].by === 'customer' && t.history[0].action === 'created' && t.history[0].t === t.created, 'history starts with created');
ok(JSON.stringify(t.app) === JSON.stringify(good.app) && !('issueOther' in t), 'app info kept; no issueOther unless Other');
ok(Object.keys(t).sort().join() === 'app,created,email,history,id,issue,lang,message,status,updated', 'exact schema, nothing extra');
ok(saved.opts.httpMetadata.contentType === 'application/json' && JSON.stringify(saved.opts.customMetadata) === JSON.stringify({ status: 'new', created: t.created, issue: 'restore', email: 'buyer@example.com' }), 'R2 metadata for the admin list');

// owner notice
const data = smtp.sent.find((s) => s.data)?.data ?? '';
ok(smtp.sent.some((s) => s.cmd === 'RCPT TO:<info@offgridsure.com>'), 'notice goes to SMTP_USER');
const subj = /^Subject: (.*)$/m.exec(data)[1];
const decoded = subj.replace(/=\?UTF-8\?B\?(.*)\?=/, (_, x) => Buffer.from(x, 'base64').toString());
ok(decoded === `New support ticket ${b1.id}: Restore code doesn’t work`, 'subject label decodes');
ok(/^Reply-To: <buyer@example\.com>$/m.test(data) && /^Content-Transfer-Encoding: base64$/m.test(data), 'Reply-To customer, base64 body');
const text = Buffer.from(data.split('\r\n\r\n')[1].replace(/\r\n/g, ''), 'base64').toString();
ok(text.includes('My code\r\nsays unknown.') && text.includes('K7QM-3XRD-9PNA') && text.includes('us-md, us-va') && text.includes('https://offgridsure.com/admin_pro#tickets'), 'body: message, app info, admin link');

// Other + issueOther
const [s2, b2] = await post({ email: 'a@b.co', issue: 'other', issueOther: '  Battery\n drains  ', message: 'It drains fast.' });
ok(s2 === 200 && JSON.parse(store.get(`.support/tickets/${b2.id}.json`).v).issueOther === 'Battery drains', 'Other keeps issueOther (one line)');
ok((await post({ email: 'a@b.co', issue: 'other', message: 'x' }))[1].error === 'bad-other', 'Other needs a few words');
ok((await post({ email: 'a@b.co', issue: 'other', issueOther: 'x'.repeat(81), message: 'x' }))[1].error === 'bad-other', 'issueOther max 80');
const [, b3] = await post({ email: 'a@b.co', issue: 'gps', issueOther: 'ignored', message: 'x' });
ok(!('issueOther' in JSON.parse(store.get(`.support/tickets/${b3.id}.json`).v)), 'issueOther ignored for other issues');

// validation
const bad = async (body, code, m) => { const [s, b] = await post(body); ok(s === 400 && b.error === code, m); };
await bad({ ...good, email: 'nope' }, 'bad-email', 'bad email');
await bad({ ...good, email: `${'a'.repeat(64)}@${'b'.repeat(190)}.com` }, 'bad-email', 'email over 254 chars');
await bad({ ...good, email: 'a@b.co>\r\nBcc: x@y.z' }, 'bad-email', 'header injection in email');
await bad({ ...good, issue: 'refund' }, 'bad-issue', 'unknown issue');
await bad({ ...good, issue: 'toString' }, 'bad-issue', 'prototype key is not an issue');
await bad({ ...good, message: '   ' }, 'bad-message', 'empty message');
await bad({ ...good, message: 42 }, 'bad-message', 'message must be text');
await bad({ ...good, message: Array(176).fill('w').join(' ') }, 'too-long', '176 words refused');
ok((await post({ ...good, message: Array(175).fill('w').join(' ') }))[0] === 200, '175 words accepted');
await bad({ ...good, message: 'x'.repeat(1501) }, 'too-long', 'over 1500 chars refused');
await bad({ ...good, lang: 'de' }, 'bad-lang', 'unknown language');
ok(JSON.parse(store.get(`.support/tickets/${(await post({ email: 'a@b.co', issue: 'gps', message: 'x' }))[1].id}.json`).v).lang === 'en', 'language defaults to en');
await bad({ ...good, app: { maps: ['md'] } }, 'bad-app', 'bad map id');
await bad({ ...good, app: { maps: Array(61).fill('us-md') } }, 'bad-app', 'max 60 maps');
await bad({ ...good, app: { code: 'nope' } }, 'bad-app', 'bad restore code');
await bad({ ...good, app: { payments: 'yes' } }, 'bad-app', 'payments on/off only');
await bad({ ...good, app: { version: 'x'.repeat(41) } }, 'bad-app', 'version max 40');
await bad({ ...good, app: 'x' }, 'bad-app', 'app must be an object');
const [, b4] = await post({ ...good, app: { version: '1', lat: 39.2, device: 'a'.repeat(32) } });
ok(JSON.stringify(JSON.parse(store.get(`.support/tickets/${b4.id}.json`).v).app) === '{"version":"1"}', 'location / device id never stored');
await bad('not json', 'bad-request', 'bad JSON');
await bad('[1]', 'bad-request', 'JSON array refused');

// rate limit, method, mail failure, route
const addr = '192.0.2.9';
for (let i = 0; i < 5; i++) await post({ email: 'a@b.co', issue: 'gps', message: 'x' }, { addr });
ok((await post({ email: 'a@b.co', issue: 'gps', message: 'x' }, { addr }))[0] === 429, '6th ticket in an hour is rate-limited');
ok((await handleSupport(env, req(null, { method: 'GET' }), {})).status === 405, 'GET not allowed');
const [s5] = await post(good, undefined, fakeSmtp({ fail: true }).connect);
ok(s5 === 200, 'SMTP failure does not fail the ticket');
const before = store.size;
const viaApi = await handleApi(req({ email: 'a@b.co', issue: 'offline', message: 'Hello there' }), { SITE }, new URL('https://offgridsure.com/api/support'), {});
ok(viaApi.status === 200 && store.size === before + 1, '/api/support routed (no mail settings: ticket only)');
ok((await handleSupport({}, req(good), {})).status === 503, 'no storage: 503');

ok(countWords('  one two\n\nthree\t') === 3 && countWords('') === 0, 'word count splits on whitespace');
