/**
 * Sending email through the owner's Titan mailbox (info@offgridsure.com) over SMTP.
 *
 * Only used for OffgridSure news sent from the admin, and only to buyers who ticked "Send me
 * OffgridSure news" at checkout. Receipts and restore codes still come from Stripe.
 *
 * Settings (site/wrangler.jsonc vars, plus one secret):
 *   SMTP_HOST            smtp.titan.email (default)
 *   SMTP_USER            info@offgridsure.com
 *   SMTP_PASSWORD        the mailbox password: a Cloudflare *Secret*, never in code or vars
 *   MAIL_POSTAL_ADDRESS  the business postal address, required in every marketing email (CAN-SPAM)
 *
 * Unsubscribing: every email carries a signed link (and the List-Unsubscribe headers Gmail and
 * Apple Mail use for their own "Unsubscribe" button). We store only a keyed hash of the address
 * that unsubscribed, never the address itself.
 */

const enc = new TextEncoder();
const dec = new TextDecoder();
const SITE = 'https://offgridsure.com';

export const mailReady = (env) => Boolean(env.SMTP_USER && env.SMTP_PASSWORD);

// ---------- unsubscribe tokens ----------

const b64url = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromB64url = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

async function hmac(env, purpose, text) {
  const key = await crypto.subtle.importKey('raw', enc.encode(env.LICENSE_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(`${purpose}:${text}`)));
}

export const normEmail = (e) => String(e ?? '').trim().toLowerCase();

/** Storage key for an unsubscribed address: a keyed hash, so the list holds no email addresses. */
export async function unsubKey(env, email) {
  const h = await hmac(env, 'unsub-key', normEmail(email));
  return `.unsubscribed/${[...h].map((b) => b.toString(16).padStart(2, '0')).join('')}`;
}

export async function unsubscribeUrl(env, email) {
  const e = normEmail(email);
  const t = b64url((await hmac(env, 'unsub', e)).slice(0, 16));
  return `${SITE}/api/unsubscribe?e=${b64url(enc.encode(e))}&t=${t}`;
}

/** The email address a link was made for, or null if the link was altered. */
export async function checkUnsubscribe(env, e, t) {
  try {
    const email = normEmail(dec.decode(fromB64url(String(e ?? ''))));
    if (!email.includes('@')) return null;
    const want = b64url((await hmac(env, 'unsub', email)).slice(0, 16));
    if (want.length !== String(t ?? '').length) return null;
    let diff = 0;
    for (let i = 0; i < want.length; i++) diff |= want.charCodeAt(i) ^ String(t).charCodeAt(i);
    return diff === 0 ? email : null;
  } catch {
    return null;
  }
}

// ---------- message ----------

/** Base64 of any length (spreading a long body into fromCharCode overflows the call stack). */
function toBase64(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

const encodeWord = (s) => (/^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${btoa(String.fromCharCode(...enc.encode(s)))}?=`);
const wrap76 = (s) => s.replace(/.{1,76}/g, '$&\r\n');

/**
 * A plain-text email. `kind`:
 *  - 'news': promotional, only to buyers who opted in; unsubscribe link + headers and the postal
 *    address (US CAN-SPAM).
 *  - 'service': about something people bought (map updates, outages, policy changes, safety
 *    notices); goes to every buyer, no unsubscribe, must not sell anything.
 */
export async function buildNews(env, to, subject, body, kind = 'news') {
  const unsub = kind === 'news' ? await unsubscribeUrl(env, to) : null;
  const from = env.SMTP_USER;
  const footer = kind === 'news'
    ? `You're getting this because you asked for OffgridSure news when you bought your maps.\nUnsubscribe with one tap: ${unsub}\n`
    : "You're getting this service message because you bought OffgridSure maps. Questions? Just reply to this email.\n";
  const text = `${body.trim()}\n\n--\n${footer}`
    + `OffgridSure, Tiblogics, a division of Tilo Group LLC.${env.MAIL_POSTAL_ADDRESS ? ` ${env.MAIL_POSTAL_ADDRESS}` : ''}\n`;
  const id = crypto.randomUUID();
  const headers = [
    `From: OffgridSure <${from}>`,
    `To: <${to}>`,
    `Subject: ${encodeWord(subject)}`,
    `Date: ${new Date().toUTCString()}`,
    `Message-ID: <${id}@offgridsure.com>`,
    'MIME-Version: 1.0',
    ...(unsub ? [`List-Unsubscribe: <${unsub}>, <mailto:${from}?subject=unsubscribe>`, 'List-Unsubscribe-Post: List-Unsubscribe=One-Click'] : []),
    'Content-Type: text/plain; charset=utf-8',
    'Content-Transfer-Encoding: base64',
  ];
  const b64 = toBase64(enc.encode(text.replace(/\r?\n/g, '\r\n')));
  return `${headers.join('\r\n')}\r\n\r\n${wrap76(b64)}`;
}

/** A plain one-to-one email (support replies, owner notices): no list headers, no marketing footer. */
export function buildPlain(env, { to, subject, text, replyTo }) {
  const headers = [
    `From: OffgridSure <${env.SMTP_USER}>`,
    `To: <${to}>`,
    ...(replyTo ? [`Reply-To: <${replyTo}>`] : []),
    `Subject: ${encodeWord(subject)}`,
    `Date: ${new Date().toUTCString()}`,
    `Message-ID: <${crypto.randomUUID()}@offgridsure.com>`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=utf-8',
    'Content-Transfer-Encoding: base64',
  ];
  const b64 = toBase64(enc.encode(text.replace(/\r?\n/g, '\r\n')));
  return `${headers.join('\r\n')}\r\n\r\n${wrap76(b64)}`;
}

// ---------- SMTP ----------

/**
 * Sends several messages over one SMTP connection (implicit TLS, port 465).
 * `connect` is cloudflare:sockets' connect (injected by tests). Returns per-recipient results; if the
 * connection fails part-way, the thrown error carries `results` for the messages already handled.
 */
export async function sendMail(env, messages, connect) {
  if (!connect) ({ connect } = await import('cloudflare:sockets'));
  const host = env.SMTP_HOST || 'smtp.titan.email';
  const socket = connect({ hostname: host, port: 465 }, { secureTransport: 'on', allowHalfOpen: false });
  const writer = socket.writable.getWriter();
  const reader = socket.readable.getReader();
  let buffer = '';

  /** Reads one (possibly multi-line) reply; throws unless its code is one of `ok`. */
  const reply = async (ok) => {
    for (;;) {
      // Only complete lines: a packet can end mid-line ("250" of "250-PIPELINING"), which would
      // otherwise look like a final reply and put every later answer one step out of sync.
      const lines = buffer.split('\r\n').slice(0, -1);
      const end = lines.findIndex((l) => /^\d{3}( |$)/.test(l));
      if (end >= 0) {
        buffer = buffer.split('\r\n').slice(end + 1).join('\r\n');
        const code = Number(lines[end].slice(0, 3));
        if (!ok.includes(code)) throw new Error(`smtp ${code}`);
        return code;
      }
      const { value, done } = await reader.read();
      if (done) throw new Error('smtp closed');
      buffer += dec.decode(value, { stream: true });
    }
  };
  const send = (line) => writer.write(enc.encode(`${line}\r\n`));

  const results = [];
  try {
    await reply([220]);
    await send('EHLO offgridsure.com');
    await reply([250]);
    await send('AUTH LOGIN');
    await reply([334]);
    await send(btoa(env.SMTP_USER));
    await reply([334]);
    await send(btoa(String.fromCharCode(...enc.encode(env.SMTP_PASSWORD))));
    await reply([235]);
    for (const m of messages) {
      try {
        await send(`MAIL FROM:<${env.SMTP_USER}>`);
        await reply([250]);
        await send(`RCPT TO:<${m.to}>`);
        await reply([250, 251]);
        await send('DATA');
        await reply([354]);
        // Dot-stuffing: a line starting with "." gets a second one (base64 bodies never do, headers might).
        await writer.write(enc.encode(`${m.data.replace(/\r\n\./g, '\r\n..')}\r\n.\r\n`));
        await reply([250]);
        results.push({ to: m.to, ok: true });
      } catch (err) {
        // `permanent`: the server refused this address for good (5xx). 4xx (rate limit, busy) may be retried.
        const code = Number(/smtp (\d{3})/.exec(err.message)?.[1]) || 0;
        results.push({ to: m.to, ok: false, error: err.message, permanent: code >= 500 });
        if (/closed/.test(err.message)) throw err;
        await send('RSET');
        await reply([250]);
      }
    }
    await send('QUIT');
    await reply([221]).catch(() => undefined);
  } catch (err) {
    // Connection lost mid-batch: callers still need to know who already got the message.
    err.results = results;
    throw err;
  } finally {
    await socket.close().catch(() => undefined);
  }
  return results;
}
