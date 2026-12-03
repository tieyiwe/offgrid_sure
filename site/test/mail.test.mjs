// Local test for site/mail.js and the unsubscribe page: node site/test/mail.test.mjs (every line must print ok).
import { buildNews, checkUnsubscribe, sendMail, unsubKey, unsubscribeUrl } from '../mail.js';
import { handleApi } from '../api.js';

const ok = (c, m) => { if (!c) { console.log('FAIL', m); process.exitCode = 1; } else console.log('ok  ', m); };
const store = new Map();
const env = {
  LICENSE_SECRET: 'secret', SMTP_USER: 'info@offgridsure.com', SMTP_PASSWORD: 'pässword', MAIL_POSTAL_ADDRESS: '1 Main St, Baltimore, MD',
  STRIPE_SECRET_KEY: 'sk_test_x',
  SITE: { async put(k, v) { store.set(k, v); }, async get() { return null; }, async head(k) { return store.has(k) ? {} : null; } },
};

/** A fake SMTP server: answers each command, records what the client sent. */
function fakeSmtp({ refuse = [], busy = [], closeAfter = 0 } = {}) {
  const sent = [];
  let inData = false;
  let pending = '';
  let push;
  let ctrl;
  let delivered = 0;
  const readable = new ReadableStream({ start(c) { ctrl = c; push = (s) => c.enqueue(new TextEncoder().encode(s)); push('220 smtp.titan.email ready\r\n'); } });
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
          if (closeAfter && ++delivered === closeAfter) { ctrl.close(); return; } // connection dropped
          continue;
        }
        const nl = pending.indexOf('\r\n');
        if (nl < 0) return;
        const line = pending.slice(0, nl);
        pending = pending.slice(nl + 2);
        sent.push({ cmd: line });
        if (line.startsWith('EHLO')) push('250-smtp.titan.email\r\n250 AUTH LOGIN\r\n');
        else if (line === 'AUTH LOGIN' || sent.filter((s) => s.cmd).length === 3) push('334 VXNlcm5hbWU6\r\n');
        else if (sent.filter((s) => s.cmd).length === 4) push('235 ok\r\n');
        else if (line.startsWith('RCPT') && refuse.some((r) => line.includes(r))) push('550 no such user\r\n');
        else if (line.startsWith('RCPT') && busy.some((r) => line.includes(r))) push('450 try later\r\n');
        else if (line === 'DATA') { inData = true; push('354 go\r\n'); }
        else if (line === 'QUIT') push('221 bye\r\n');
        else push('250 ok\r\n');
      }
    },
  });
  return { sent, connect: (addr, opts) => { sent.push({ addr, opts }); return { readable, writable, close: async () => {} }; } };
}

// message
const msg = await buildNews(env, 'buyer@example.com', 'Nouvelles cartes', 'Hello\nCalifornia is here.');
ok(/^Subject: =\?UTF-8\?B\?/m.test(msg) === false && msg.includes('Subject: Nouvelles cartes'), 'ASCII subject kept as is');
ok((await buildNews(env, 'a@b.co', 'Cartes à jour', 'x')).includes('Subject: =?UTF-8?B?'), 'accented subject encoded');
ok(/^List-Unsubscribe: <https:\/\/offgridsure\.com\/api\/unsubscribe\?e=/m.test(msg) && msg.includes('List-Unsubscribe-Post: List-Unsubscribe=One-Click'), 'one-click unsubscribe headers');
const body = Buffer.from(msg.split('\r\n\r\n')[1].replace(/\r\n/g, ''), 'base64').toString();
ok(body.includes('California is here.') && body.includes('Unsubscribe with one tap: https://') && body.includes('1 Main St, Baltimore, MD'), 'footer: unsubscribe link and postal address');

// SMTP
const s1 = fakeSmtp({ refuse: ['bad@example.com'] });
const res = await sendMail(env, [{ to: 'one@example.com', data: msg }, { to: 'bad@example.com', data: msg }, { to: 'two@example.com', data: msg }], s1.connect);
ok(s1.sent[0].addr.hostname === 'smtp.titan.email' && s1.sent[0].addr.port === 465 && s1.sent[0].opts.secureTransport === 'on', 'TLS to smtp.titan.email:465');
ok(res.map((r) => r.ok).join() === 'true,false,true', 'refused address reported, others still sent');
ok(s1.sent.some((s) => s.cmd === Buffer.from('pässword').toString('base64')), 'password sent as UTF-8 base64 (AUTH LOGIN)');
ok(s1.sent.filter((s) => s.data).length === 2 && s1.sent.some((s) => s.cmd === 'RSET'), 'two messages delivered, RSET after the refusal');

// unsubscribe link
const url = new URL(await unsubscribeUrl(env, 'Buyer@Example.com'));
ok(await checkUnsubscribe(env, url.searchParams.get('e'), url.searchParams.get('t')) === 'buyer@example.com', 'link verifies');
ok(await checkUnsubscribe(env, url.searchParams.get('e'), 'AAAA' + url.searchParams.get('t').slice(4)) === null, 'altered link refused');
const SEC = { 'Content-Security-Policy': "form-action 'none'" };
const get = await handleApi(new Request(url, { method: 'GET' }), env, url, SEC);
const page = await get.text();
ok(get.status === 200 && page.includes('<form method="post">') && store.size === 0, 'GET shows a confirm button, unsubscribes nobody (mail scanners)');
ok(get.headers.get('Content-Security-Policy').includes("form-action 'self'"), 'page allows its own form');
const post = await handleApi(new Request(url, { method: 'POST', body: 'List-Unsubscribe=One-Click' }), env, url, SEC);
const key = await unsubKey(env, 'buyer@example.com');
ok(post.status === 200 && store.has(key) && !key.includes('example'), 'POST unsubscribes; stored as a hash, not the address');
const bad = new URL(url); bad.searchParams.set('t', 'x');
ok((await (await handleApi(new Request(bad, { method: 'POST' }), env, bad, SEC)).text()).includes('not valid') && store.size === 1, 'bad link changes nothing');
// service notices: to every buyer, no unsubscribe, reply invitation
const svc = await buildNews({ ...env, MAIL_POSTAL_ADDRESS: '' }, 'buyer@example.com', 'Maryland map update', 'A fresher map is ready.', 'service');
const svcBody = Buffer.from(svc.split('\r\n\r\n')[1].replace(/\r\n/g, ''), 'base64').toString();
ok(!svc.includes('List-Unsubscribe') && !svcBody.includes('Unsubscribe'), 'service notice: no unsubscribe link');
ok(svcBody.includes('service message because you bought') && svcBody.includes('reply to this email'), 'service notice: says why and invites replies');

// Temporary refusals stay retryable; a dropped connection still reports who already got it.
{
  const m = (to) => ({ to, data: 'Subject: x\r\n\r\nhi' });
  const t = fakeSmtp({ busy: ['later@example.com'], refuse: ['gone@example.com'] });
  const r = await sendMail(env, [m('later@example.com'), m('gone@example.com'), m('fine@example.com')], t.connect);
  ok(r[0].ok === false && r[0].permanent === false, '4xx refusal is temporary (retried next press)');
  ok(r[1].ok === false && r[1].permanent === true, '5xx refusal is permanent');
  ok(r[2].ok === true, 'later messages still go out');
  const c = fakeSmtp({ closeAfter: 2 });
  let err = null;
  try { await sendMail(env, [m('a@example.com'), m('b@example.com'), m('c@example.com')], c.connect); } catch (e) { err = e; }
  ok(err && Array.isArray(err.results) && err.results.filter((x) => x.ok).length === 2, 'dropped connection: thrown error lists the 2 already delivered');
}

// A reply split across packets ("250" then "-PIPELINING…") must not be read as the final answer.
{
  const t = fakeSmtp();
  const real = t.connect;
  const split = (addr, opts) => {
    const sock = real(addr, opts);
    const reader = sock.readable.getReader();
    const readable = new ReadableStream({
      async pull(c) {
        const { value, done } = await reader.read();
        if (done) return c.close();
        const text = new TextDecoder().decode(value);
        const cut = text.indexOf('-');
        if (cut > 0) { c.enqueue(new TextEncoder().encode(text.slice(0, cut))); c.enqueue(new TextEncoder().encode(text.slice(cut))); }
        else c.enqueue(value);
      },
    });
    return { ...sock, readable };
  };
  const r = await sendMail(env, [{ to: 'x@example.com', data: 'Subject: x\r\n\r\nhi' }], split);
  ok(r[0]?.ok === true, 'multi-line reply split mid-line: still in sync');
}
