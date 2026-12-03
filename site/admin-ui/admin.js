// OffgridSure owner admin (served by site/admin.js after the Cloudflare Access check).
// Every value goes on the page as text nodes (never parsed as HTML).

const $ = (sel) => document.querySelector(sel);
const main = $('#main');

/** h('div', { class: 'x', onclick }, 'text', child) */
function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs ?? {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of children.flat()) {
    if (c === undefined || c === null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

// ---------- API ----------

class ApiError extends Error {
  constructor(code, data) {
    super(code);
    this.data = data;
  }
}

async function api(path, body) {
  let res;
  try {
    res = await fetch(`/admin_pro/api/${path}`, {
      method: body ? 'POST' : 'GET',
      headers: body ? { 'X-Admin': '1', 'Content-Type': 'application/json' } : { 'X-Admin': '1' },
      body: body ? JSON.stringify(body) : undefined,
      credentials: 'same-origin',
      redirect: 'manual', // an expired Access session answers with a redirect to the login page
      cache: 'no-store',
    });
  } catch {
    throw new ApiError('network');
  }
  if (res.type === 'opaqueredirect' || res.status === 401 || res.status === 403) throw new ApiError('session');
  let data = {};
  try {
    data = await res.json();
  } catch { /* not JSON */ }
  if (!res.ok) throw new ApiError(data.error ?? `http-${res.status}`, data);
  return data;
}

const MESSAGES = {
  'mail-not-configured': 'Email is not set up yet: add SMTP_PASSWORD (as a Secret) in Cloudflare.',
  'postal-address-missing': 'Add your business postal address (MAIL_POSTAL_ADDRESS) first: US law requires it in news emails.',
  'send-failed': 'The mail server refused or did not answer. Nothing was marked as sent; try again in a few minutes.',
  'text-too-long': 'That text is too long.',
  'bad-subject': 'Add a subject.',
  session: 'Your login expired. Reload the page to sign in again.',
  network: 'No connection. Check the network and try again.',
  'rate-limited': 'Too many changes in a minute. Wait a moment.',
  'bad-code': 'That is not a restore code (format XXXX-XXXX-XXXX) or a Stripe payment id (pi_…).',
  'unknown-code': 'No license or payment found for that code.',
  'too-many-states': 'More states than this plan allows. Remove one first or change the plan.',
  'confirm-required': 'Type ON to confirm.',
  'not-ready': 'Payments can’t be turned on yet. Missing: ',
  'stripe-not-configured': 'Stripe is not configured (STRIPE_SECRET_KEY secret).',
  'empty-message': 'Write the message in at least one language.',
  'text-too-long': 'Text is too long.',
  'not-unlocked': 'That state is not unlocked.',
  'server-error': 'Something went wrong on the server. Try again.',
};
const explain = (e) => (MESSAGES[e.message] ?? `Error: ${e.message}`) + (e.message === 'not-ready' ? (e.data?.missing ?? []).join(', ') : '');

function flash(text, kind = 'ok') {
  const b = $('#banner');
  b.className = `banner ${kind}`;
  b.textContent = text;
  b.hidden = false;
  clearTimeout(flash.t);
  if (kind === 'ok') flash.t = setTimeout(() => { b.hidden = true; }, 4000);
}
const showError = (e) => {
  flash(explain(e), 'error');
  if (e.message === 'session') {
    const b = $('#banner');
    b.append(' ', h('button', { class: 'btn small', onclick: () => location.reload() }, 'Reload'));
  }
};

/** Runs an action with the button disabled; shows errors. */
async function busy(btn, fn) {
  btn.disabled = true;
  try {
    return await fn();
  } catch (e) {
    showError(e);
    return undefined;
  } finally {
    btn.disabled = false;
  }
}

/** Modal confirmation. extra: optional element (e.g. an input) inside the dialog. */
function confirmDialog(title, body, { ok = 'Confirm', danger = false, extra, validate } = {}) {
  const d = $('#dialog');
  $('#dialog-title').textContent = title;
  const b = $('#dialog-body');
  b.replaceChildren(...[].concat(body).map((p) => (p instanceof Node ? p : h('p', {}, p))), ...(extra ? [extra] : []));
  const okBtn = $('#dialog-ok');
  okBtn.textContent = ok;
  okBtn.className = `btn ${danger ? 'danger' : 'primary'}`;
  const check = () => { okBtn.disabled = validate ? !validate() : false; };
  check();
  extra?.addEventListener?.('input', check);
  $('#dialog-cancel').onclick = () => d.close('cancel');
  return new Promise((resolve) => {
    d.addEventListener('close', () => resolve(d.returnValue === 'ok'), { once: true });
    d.returnValue = 'cancel';
    d.showModal();
  });
}

// ---------- formatting ----------

const money = (cents, cur) => new Intl.NumberFormat(undefined, { style: 'currency', currency: (cur || 'usd').toUpperCase() }).format(cents / 100);
const moneyMap = (m) => (Object.keys(m ?? {}).length ? Object.entries(m).map(([c, v]) => money(v, c)).join(' + ') : money(0, 'usd'));
const fmtDate = (iso) => (iso ? new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '—');
const fmtSize = (b) => (b >= 1e9 ? `${(b / 1e9).toFixed(2)} GB` : `${Math.round(b / 1e6)} MB`);
const TIER_NAMES = { 1: 'Essential (1 state)', 2: 'Family (5 states)', 3: 'Nationwide (all states)' };
const stat = (label, value, sub) => h('div', { class: 'stat' }, h('div', { class: 'label' }, label), h('div', { class: 'value' }, value), sub ? h('div', { class: 'sub' }, sub) : null);
const pill = (text, kind) => h('span', { class: `pill ${kind}` }, text);

let STATE_LIST = []; // [{id, name}] from /config
async function states() {
  if (!STATE_LIST.length) STATE_LIST = (await api('config')).states;
  return STATE_LIST;
}
const stateSelect = (list, attrs = {}) => h('select', attrs, h('option', { value: '' }, 'Choose a state…'), list.map((s) => h('option', { value: s.id }, `${s.name} (${s.id})`)));

// ---------- views ----------

const views = {
  async dashboard() {
    const d = await api(`dashboard?tz=${new Date().getTimezoneOffset()}`);
    const out = [];
    const pay = d.payments;
    out.push(h('div', { class: 'card' },
      h('div', { class: 'row' }, h('strong', {}, 'Payments: '), pill(pay.effective.toUpperCase(), pay.effective === 'on' ? 'ok' : 'warn'),
        h('span', { class: 'muted small' }, pay.override ? '(set in admin)' : '(from wrangler PAYMENTS)'),
        d.unlocks ? pill(`${d.unlocks} disaster unlock${d.unlocks > 1 ? 's' : ''}`, 'info') : null),
      setupList(d.setup)));
    if (d.sales.error) {
      out.push(h('div', { class: 'card' }, h('h2', {}, 'Sales'), h('p', { class: 'muted' }, d.sales.error === 'stripe-not-configured' ? 'Stripe key not set.' : 'Stripe is unreachable right now.')));
    } else {
      const w = d.sales.windows;
      const labels = { today: 'Today', d7: 'Last 7 days', d30: 'Last 30 days', all: 'All time' };
      out.push(h('div', { class: 'card' }, h('h2', {}, 'Sales'),
        h('div', { class: 'grid' }, Object.entries(labels).map(([k, l]) => stat(l, moneyMap(w[k].revenue), `${w[k].count} sale${w[k].count === 1 ? '' : 's'}${k === 'all' && d.sales.truncated ? ' (first 3000 only)' : ''}`))),
        h('h3', {}, 'By plan (last 30 days / all time)'),
        h('div', { class: 'grid' }, [1, 2, 3].map((t) => stat(TIER_NAMES[t], `${w.d30.byTier[t].count} / ${w.all.byTier[t].count}`, `${moneyMap(w.d30.byTier[t].revenue)} / ${moneyMap(w.all.byTier[t].revenue)}`))),
        h('h3', {}, 'Refunds and disputes'),
        h('div', { class: 'grid' },
          stat('Refunds (30 days)', d.sales.refunds.d30, `all time ${d.sales.refunds.all}`),
          stat('Refunded total', moneyMap(d.sales.refunds.amount)),
          stat('Disputes', d.sales.disputes.all, d.sales.disputes.open ? `${d.sales.disputes.open} need a response` : 'none open')),
        h('p', { class: 'muted small' }, `From Stripe, updated ${fmtDate(d.sales.at)}. New payments can take a minute to appear.`)));
    }
    const l = d.licenses;
    out.push(h('div', { class: 'card' }, h('h2', {}, 'Licenses'),
      h('div', { class: 'grid' },
        stat('Active', l.active, `${l.revoked} revoked, ${l.comp} comp`),
        ...[1, 2, 3].map((t) => stat(TIER_NAMES[t], l.byTier[t], l.active ? `${Math.round((l.byTier[t] / l.active) * 100)}% of active` : ''))),
      l.truncated || l.unread ? h('p', { class: 'muted small' }, 'Counts are partial (very many licenses).') : null));
    main.replaceChildren(...out);
  },

  async license() {
    const input = h('input', { id: 'q', placeholder: 'XXXX-XXXX-XXXX or pi_…', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', inputmode: 'text' });
    const result = h('div');
    const go = h('button', { class: 'btn primary', type: 'submit' }, 'Look up');
    const form = h('form', { class: 'card', onsubmit: (e) => {
      e.preventDefault();
      busy(go, async () => showLicense(result, await api(`license?q=${encodeURIComponent(input.value.trim())}`)));
    } }, h('h2', {}, 'Find a license'), h('label', { for: 'q' }, 'Restore code (from the buyer’s Stripe receipt) or Stripe payment id'), input, h('div', { class: 'row end' }, go));
    main.replaceChildren(form, result);
    input.focus();
  },

  async comp() {
    const tier = h('select', { id: 'tier' }, [1, 2, 3].map((t) => h('option', { value: t, selected: t === 3 }, TIER_NAMES[t])));
    const count = h('input', { id: 'count', type: 'number', min: 1, max: 25, value: 1, inputmode: 'numeric' });
    const note = h('input', { id: 'note', maxlength: 200, placeholder: 'e.g. Press: Local News, Red Cross volunteer, giveaway Dec' });
    const out = h('div');
    const go = h('button', { class: 'btn primary', type: 'submit' }, 'Create');
    const form = h('form', { class: 'card', onsubmit: (e) => {
      e.preventDefault();
      busy(go, async () => {
        const r = await api('comp', { tier: Number(tier.value), count: Number(count.value), note: note.value });
        flash(`Created ${r.codes.length} free license${r.codes.length > 1 ? 's' : ''}.`);
        const text = r.codes.join('\n');
        out.replaceChildren(h('div', { class: 'card' }, h('h2', {}, `${r.tierName}: give ${r.codes.length > 1 ? 'these codes' : 'this code'}`),
          h('ul', { class: 'list' }, r.codes.map((c) => h('li', {}, h('span', { class: 'code' }, c)))),
          h('p', { class: 'muted small' }, 'In the app: Plans → “I have a restore code” → enter the code → Unlock.'),
          h('div', { class: 'row' }, h('button', { class: 'btn', type: 'button', onclick: async (ev) => {
            try {
              await navigator.clipboard.writeText(text);
              ev.target.textContent = 'Copied';
            } catch {
              flash('Copy failed: press and hold the code to copy it.', 'error');
            }
          } }, 'Copy'))));
        loadComps(list);
      });
    } },
    h('h2', {}, 'Free license (comp)'),
    h('p', { class: 'muted small' }, 'For press, partners, giveaways and relief workers. Nothing about the person is stored; the note is for you.'),
    h('div', { class: 'two' }, h('div', {}, h('label', { for: 'tier' }, 'Plan'), tier), h('div', {}, h('label', { for: 'count' }, 'How many codes'), count)),
    h('label', { for: 'note' }, 'Note (optional, for you)'), note,
    h('div', { class: 'row end' }, go));
    const list = h('div', { class: 'card' }, h('p', { class: 'muted' }, 'Loading recent comps…'));
    main.replaceChildren(form, out, list);
    loadComps(list);
  },

  async disaster() {
    const list = await states();
    const cfg = await api('config');
    const sel = stateSelect(list, { id: 'dstate' });
    const days = h('input', { id: 'days', type: 'number', min: 1, max: 90, value: 30, inputmode: 'numeric' });
    const note = h('input', { id: 'dnote', maxlength: 120, placeholder: 'e.g. Hurricane Milton, FEMA DR-4834' });
    const active = h('div', { class: 'card' });
    const renderActive = (unlocks) => {
      active.replaceChildren(h('h2', {}, 'Active unlocks'),
        unlocks.length ? h('ul', { class: 'list' }, unlocks.map((u) => h('li', {},
          h('div', {}, h('strong', {}, u.name), ' ', h('span', { class: 'muted small' }, `free until ${fmtDate(u.until)}`), u.note ? h('div', { class: 'muted small' }, u.note) : null),
          h('button', { class: 'btn danger small', onclick: async (e) => {
            if (!(await confirmDialog(`End unlock for ${u.name}?`, 'Downloads of this state will need a license again (within about a minute).', { ok: 'End now', danger: true }))) return;
            await busy(e.target, async () => {
              const r = await api('disaster', { state: u.state, end: true });
              flash(`Unlock for ${u.name} ended.`);
              renderActive(r.unlocks);
            });
          } }, 'End now'))))
          : h('p', { class: 'muted' }, 'None.'));
    };
    renderActive(cfg.unlocks);
    const go = h('button', { class: 'btn primary', type: 'submit' }, 'Unlock');
    const form = h('form', { class: 'card', onsubmit: async (e) => {
      e.preventDefault();
      if (!sel.value) return flash('Choose a state.', 'error');
      const name = sel.selectedOptions[0].textContent;
      if (!(await confirmDialog('Free downloads for a disaster', [`${name}: everyone can download this state’s maps for free for ${days.value} days.`, 'Prices never change for disasters; this only lifts the license check.'], { ok: 'Unlock' }))) return;
      busy(go, async () => {
        const r = await api('disaster', { state: sel.value, days: Number(days.value), note: note.value });
        flash(`${name} unlocked.`);
        renderActive(r.unlocks);
      });
    } },
    h('h2', {}, 'Disaster unlock'),
    h('p', { class: 'muted small' }, 'For a declared disaster: the state’s maps download free for everyone until the end date. Takes effect within about a minute.'),
    h('label', { for: 'dstate' }, 'State'), sel,
    h('div', { class: 'two' }, h('div', {}, h('label', { for: 'days' }, 'Days'), days), h('div', {}, h('label', { for: 'dnote' }, 'Disaster (optional)'), note)),
    h('div', { class: 'row end' }, go));
    main.replaceChildren(form, active);
  },

  async maps() {
    const { states: rows } = await api('catalog');
    const missing = rows.filter((r) => !r.published);
    const total = rows.filter((r) => r.published).reduce((s, r) => s + r.download, 0);
    main.replaceChildren(h('div', { class: 'card' },
      h('h2', {}, 'Maps catalog'),
      h('div', { class: 'grid' }, stat('Published', `${rows.length - missing.length} / ${rows.length}`), stat('Missing', missing.length, missing.map((r) => r.id).join(' ')), stat('All downloads', fmtSize(total))),
      h('div', { class: 'scroll' }, h('table', {},
        h('thead', {}, h('tr', {}, h('th', {}, 'State'), h('th', {}, 'Status'), h('th', {}, 'Version'), h('th', {}, 'Download'))),
        h('tbody', {}, [...missing, ...rows.filter((r) => r.published)].map((r) => h('tr', { class: r.published ? '' : 'missing' },
          h('td', {}, r.name, h('div', { class: 'muted small' }, r.id)),
          h('td', {}, r.published ? pill('Published', 'ok') : pill(r.error ? 'Error' : 'Missing', 'bad')),
          h('td', { class: 'small' }, r.version ?? '—'),
          h('td', { class: 'small' }, r.published ? fmtSize(r.download) : '—'))))))));
  },

  async settings() {
    const cfg = await api('config');
    const payCard = h('div', { class: 'card' });
    const renderPay = (p) => {
      const on = p.effective === 'on';
      payCard.replaceChildren(h('h2', {}, 'Payments'),
        h('p', { class: 'big-switch' }, 'Payments are ', pill(on ? 'ON' : 'OFF', on ? 'ok' : 'warn')),
        h('p', { class: 'muted small' }, on ? 'Map downloads need a license (except disaster unlocks).' : 'All maps download free.',
          ' ', p.override ? `Set here in admin (wrangler PAYMENTS is “${p.env}”).` : `From wrangler PAYMENTS (“${p.env}”).`),
        setupList(cfg.setup),
        h('div', { class: 'row' },
          on ? h('button', { class: 'btn danger', onclick: (e) => setPay(e.target, 'off') }, 'Turn payments OFF')
            : h('button', { class: 'btn primary', onclick: (e) => setPay(e.target, 'on') }, 'Turn payments ON'),
          p.override ? h('button', { class: 'btn', onclick: (e) => setPay(e.target, 'default') }, 'Use wrangler value') : null));
    };
    const setPay = async (btn, value) => {
      let body = { value };
      if (value === 'on') {
        const input = h('input', { placeholder: 'Type ON', autocapitalize: 'characters', autocomplete: 'off', 'aria-label': 'Type ON to confirm' });
        const ok = await confirmDialog('Turn payments ON?', [
          h('div', { class: 'warnbox' }, h('strong', {}, 'Every map download will need a paid license.'),
            h('p', {}, 'Only do this when the app version with the Plans screen (built with VITE_PAYMENTS=on) is live; older app builds don’t send a license and their downloads will fail.')),
          'Maps already on people’s phones keep working offline. Stripe must be in live mode with the webhook set up.',
          'Type ON to confirm.'], { ok: 'Turn payments ON', danger: true, extra: input, validate: () => input.value.trim().toUpperCase() === 'ON' });
        if (!ok) return;
        body = { value, confirm: 'ON' };
      } else if (value === 'off') {
        if (!(await confirmDialog('Turn payments OFF?', 'All maps will download free for everyone until you turn payments back on.', { ok: 'Turn OFF', danger: true }))) return;
      }
      busy(btn, async () => {
        const r = await api('payments', body);
        flash(`Payments are now ${r.payments.effective.toUpperCase()}.`);
        renderPay(r.payments);
      });
    };
    renderPay(cfg.payments);

    const a = cfg.announcement ?? {};
    const en = h('textarea', { id: 'en', maxlength: 280, placeholder: 'English' });
    en.value = a.en ?? '';
    const fr = h('textarea', { id: 'fr', maxlength: 280, placeholder: 'Français' });
    fr.value = a.fr ?? '';
    const level = h('select', { id: 'level' }, h('option', { value: 'info' }, 'Info'), h('option', { value: 'warning', selected: a.level === 'warning' }, 'Warning'));
    const status = h('p', { class: 'muted small' }, a.updatedAt ? `Live since ${fmtDate(a.updatedAt)}.` : 'No announcement is live.');
    const save = h('button', { class: 'btn primary', type: 'submit' }, 'Publish');
    const clear = h('button', { class: 'btn', type: 'button', onclick: async () => {
      if (!(await confirmDialog('Remove the announcement?', 'The banner disappears from the app within a few minutes.', { ok: 'Remove', danger: true }))) return;
      busy(clear, async () => {
        await api('announcement', { clear: true });
        en.value = '';
        fr.value = '';
        status.textContent = 'No announcement is live.';
        flash('Announcement removed.');
      });
    } }, 'Remove');
    const annCard = h('form', { class: 'card', onsubmit: (e) => {
      e.preventDefault();
      busy(save, async () => {
        const r = await api('announcement', { en: en.value, fr: fr.value, level: level.value });
        status.textContent = `Live since ${fmtDate(r.announcement.updatedAt)}.`;
        flash('Announcement published.');
      });
    } },
    h('h2', {}, 'Announcement banner'),
    h('p', { class: 'muted small' }, 'Short message shown in the app and on the site (public at /api/announcement). Max 280 characters each.'),
    h('label', { for: 'en' }, 'English'), en, h('label', { for: 'fr' }, 'French'), fr,
    h('label', { for: 'level' }, 'Style'), level, status,
    h('div', { class: 'row end' }, clear, save));
    main.replaceChildren(payCard, annCard);
  },

  async email() {
    const d = await api('news');
    const c = d.checks;
    const subject = h('input', { id: 'nsub', maxlength: 150, placeholder: 'e.g. California, Oregon and Washington maps are here' });
    const text = h('textarea', { id: 'nbody', rows: 10, maxlength: 6000, placeholder: 'Write in plain words. A one-tap unsubscribe link and your business address are added at the bottom automatically.' });
    const status = h('p', { class: 'muted small', role: 'status' });
    // Two kinds: service notices go to every buyer (no selling); news only to buyers who opted in.
    let kind = 'service';
    const KINDS = {
      service: { who: `All buyers (${d.buyers ?? '?'})`, button: 'Send to all buyers',
        hint: 'For information about what people bought: map updates, outages, policy changes, safety notices. Do not promote anything here (no upgrades, offers or new paid states), or it legally becomes a news email. No postal address needed.' },
      news: { who: `Buyers who asked for news (${d.audience ?? '?'})`, button: 'Send to everyone who opted in',
        hint: 'For promotion: new states, new features, offers. Only buyers who ticked the news box get it, with a one-tap unsubscribe link and your postal address added automatically.' },
    };
    const hint = h('p', { class: 'muted small' });
    const choice = h('div', { class: 'row', role: 'radiogroup', 'aria-label': 'Kind of email' }, ...Object.entries(KINDS).map(([k, v]) =>
      h('label', { class: 'row' }, h('input', { type: 'radio', name: 'nkind', value: k, checked: k === kind, style: 'width:auto;min-height:0', onchange: () => setKind(k) }), ` ${v.who}`)));
    const setKind = (k) => {
      kind = k;
      hint.textContent = KINDS[k].hint;
      if (!current) go.textContent = KINDS[k].button;
    };
    const test = h('button', { class: 'btn', type: 'button', onclick: () => busy(test, async () => {
      const r = await api('news/test', { subject: subject.value, body: text.value, kind });
      flash(`Test sent to ${r.sentTo}. Check how it looks before sending to everyone.`);
    }) }, 'Send me a test');
    let current = null;
    const go = h('button', { class: 'btn primary', type: 'button', onclick: async () => {
      const n = kind === 'service' ? d.buyers : d.audience;
      if (!current && !(await confirmDialog(kind === 'service' ? 'Send this service notice to all buyers?' : 'Send this news to everyone who opted in?',
        `${n ?? '?'} people will get this email. It goes out in groups of 40: press "Send next group" until it says done.`, { ok: 'Start sending' }))) return;
      busy(go, async () => {
        const r = await api('news/send', current ? { id: current } : { subject: subject.value, body: text.value, kind });
        current = r.done ? null : r.id;
        status.textContent = r.done ? `Done: sent to ${r.sent}${r.failed ? `, ${r.failed} address(es) refused by the mail server` : ''}.`
          : `Sent ${r.sent} so far, ${r.remaining} to go.`;
        go.textContent = r.done ? KINDS[kind].button : 'Send next group';
        subject.disabled = text.disabled = Boolean(current);
      });
    } }, 'Send to everyone who opted in');
    const setup = h('ul', { class: 'small' },
      h('li', {}, c.mailbox ? `Mailbox: ${c.from} ✓` : 'Mailbox: not set (SMTP_USER var and SMTP_PASSWORD secret)'),
      h('li', {}, c.postalAddress ? 'Postal address in footer ✓' : 'Postal address: missing (MAIL_POSTAL_ADDRESS var). Needed for news only; service notices can go out without it.'));
    const history = (d.campaigns ?? []).map((x) => h('li', {}, `${fmtDate(x.created)} · ${x.kind === 'service' ? 'Service' : 'News'} · "${x.subject}" · ${x.sentCount} sent${x.failedCount ? `, ${x.failedCount} refused` : ''}${x.done ? '' : ' (not finished)'}`, x.done ? null
      : h('button', { class: 'btn small', type: 'button', onclick: () => { current = x.id; kind = x.kind ?? 'news'; subject.value = x.subject; subject.disabled = text.disabled = true; go.textContent = 'Send next group'; go.click(); } }, 'Continue')));
    setKind(kind);
    main.replaceChildren(
      h('div', { class: 'card' }, h('h2', {}, 'Email buyers'),
        h('p', {}, d.buyers === null ? 'Could not read buyers from Stripe right now.' : `${d.buyers} buyer(s) in total, ${d.audience ?? '?'} of them asked for news.`),
        h('p', { class: 'muted small' }, 'Emails go from your mailbox through Titan. Receipts and restore codes still come from Stripe, not from here.'),
        setup),
      h('div', { class: 'card' },
        h('p', {}, h('strong', {}, 'Who gets it')), choice, hint,
        h('label', { for: 'nsub' }, 'Subject'), subject,
        h('label', { for: 'nbody' }, 'Message'), text,
        h('div', { class: 'row end' }, test, go), status),
      history.length ? h('div', { class: 'card' }, h('h3', {}, 'Sent before'), h('ul', { class: 'small' }, history)) : '');
  },
  async audit() {
    const { entries } = await api('audit');
    main.replaceChildren(h('div', { class: 'card' }, h('h2', {}, 'Audit log'),
      h('p', { class: 'muted small' }, `Latest ${entries.length} admin changes, newest first.`),
      entries.length ? h('div', { class: 'scroll' }, h('table', { class: 'audit' },
        h('thead', {}, h('tr', {}, h('th', {}, 'When'), h('th', {}, 'Who'), h('th', {}, 'Action'), h('th', {}, 'Target / details'))),
        h('tbody', {}, entries.map((e) => h('tr', {},
          h('td', { class: 'small' }, fmtDate(e.t)), h('td', { class: 'small' }, e.email), h('td', {}, e.action),
          h('td', { class: 'mono' }, e.target, e.detail ? h('div', { class: 'muted' }, JSON.stringify(e.detail)) : null))))))
        : h('p', { class: 'muted' }, 'Nothing yet.')));
  },
};

function setupList(s) {
  const item = (ok, text) => h('li', {}, h('span', {}, text), pill(ok ? 'OK' : 'Missing', ok ? 'ok' : 'bad'));
  return h('ul', { class: 'list small' },
    h('li', {}, h('span', {}, 'Stripe key'), pill(s.stripeMode === 'missing' ? 'Missing' : s.stripeMode.toUpperCase(), s.stripeMode === 'live' ? 'ok' : s.stripeMode === 'test' ? 'warn' : 'bad')),
    item(s.webhookSecret, 'Stripe webhook secret'), item(s.licenseSecret, 'License secret'), item(s.prices, 'Stripe price ids'));
}

async function loadComps(el) {
  try {
    const l = await api('licenses');
    const comps = l.recentComps;
    el.replaceChildren(h('h2', {}, `Comp licenses (${l.comp})`),
      comps.length ? h('ul', { class: 'list' }, comps.map((c) => h('li', {},
        h('span', {}, h('button', { class: 'btn small', onclick: () => openLicense(c.code) }, c.code)),
        h('span', { class: 'small muted' }, `${TIER_NAMES[c.tier] ?? '?'} · ${fmtDate(c.uploaded)}`), c.revoked ? pill('Revoked', 'bad') : null)))
        : h('p', { class: 'muted' }, 'None yet.'));
  } catch (e) {
    el.replaceChildren(h('p', { class: 'muted' }, explain(e)));
  }
}

async function openLicense(code) {
  await show('license');
  $('#q').value = code;
  $('#q').form.requestSubmit();
}

async function showLicense(el, d) {
  const list = await states();
  const lic = d.license;
  const pay = d.payment;
  const payCard = pay && !pay.error
    ? h('div', {}, h('h3', {}, 'Stripe payment'),
      h('p', {}, money(pay.amount, pay.currency), ' · ', TIER_NAMES[pay.tier] ?? 'no plan', ' · ', fmtDate(pay.created), ' ', pill(pay.status, pay.status === 'succeeded' ? 'ok' : 'warn')),
      h('a', { href: pay.url, target: '_blank', rel: 'noopener noreferrer' }, 'Open in Stripe dashboard ↗'))
    : h('p', { class: 'muted small' }, pay?.error ? 'Stripe lookup failed.' : 'No Stripe payment (comp license or not found).');
  if (!lic) {
    el.replaceChildren(h('div', { class: 'card' }, h('h2', { class: 'code' }, d.code),
      h('p', {}, 'Paid, but never activated on a phone. The buyer can enter the code in the app; changes below create the license.'), payCard,
      editor(d.code, { tier: pay?.tier ?? 1, states: [], revoked: false, maps: pay?.tier === 3 ? 'all' : pay?.tier === 2 ? 5 : 1 }, list, el)));
    return;
  }
  el.replaceChildren(h('div', { class: 'card' },
    h('div', { class: 'row' }, h('h2', { class: 'code' }, lic.code), lic.revoked ? pill('Revoked', 'bad') : pill('Active', 'ok'), lic.comp ? pill('Comp', 'info') : null),
    h('p', {}, h('strong', {}, lic.tierName), lic.maps === 'all' ? ' · every state' : ` · ${lic.states.length} of ${lic.maps} states chosen`),
    lic.comp && lic.note ? h('p', { class: 'muted small' }, `Note: ${lic.note}`) : null,
    lic.created ? h('p', { class: 'muted small' }, `Created ${fmtDate(lic.created)}`) : null,
    lic.updated ? h('p', { class: 'muted small' }, `Last changed ${fmtDate(lic.updated)}`) : null,
    payCard,
    phones(lic, el),
    editor(lic.code, { tier: lic.tier, states: lic.states.map((s) => s.id), revoked: lic.revoked, maps: lic.maps }, list, el)));
}

/** Phones using the license, and the controls for a customer who lost or replaced phones. */
function phones(lic, el) {
  const list = lic.devices ?? [];
  const change = (patch, btn) => busy(btn, async () => {
    const r = await api('license/update', { code: lic.code, ...patch });
    flash(r.unchanged ? 'Nothing changed.' : 'Saved.');
    showLicense(el, { ...(await api(`license?q=${encodeURIComponent(lic.code)}`)) });
  });
  const reset = h('button', { class: 'btn', type: 'button', onclick: async () => {
    if (!(await confirmDialog('Reset phones?', 'Clears every phone and the monthly move counter. The next phone to enter the code takes a slot. Maps already on phones keep working offline.', { ok: 'Reset phones' }))) return;
    change({ resetDevices: true, reason: 'phones reset by admin' }, reset);
  } }, 'Reset phones');
  const extra = h('input', { id: 'eextra', type: 'number', min: 0, max: 20, value: lic.extraDevices ?? 0 });
  const saveExtra = h('button', { class: 'btn', type: 'button', onclick: () => change({ extraDevices: Number(extra.value) }, saveExtra) }, 'Save');
  return h('div', {},
    h('h3', {}, `Phones (${list.length} of ${lic.deviceLimit ?? '?'})`),
    list.length ? h('ul', { class: 'small' }, list.map((d) => h('li', {}, `${d.label || 'Phone'} · ${d.id} · added ${d.added ? fmtDate(d.added) : '?'} · last used ${d.seen ? fmtDate(d.seen) : '?'}`)))
      : h('p', { class: 'muted small' }, 'No phone has used this code yet.'),
    h('p', { class: 'muted small' }, `Moves to a new phone in the last 30 days: ${lic.swaps30 ?? 0} of ${lic.swapLimit ?? 3}.`),
    h('label', { for: 'eextra' }, 'Extra phones (on top of the plan)'),
    h('div', { class: 'row' }, extra, saveExtra),
    h('div', { class: 'row end' }, reset));
}

/** Plan, states and revoke controls for one license. */
function editor(code, cur, list, el) {
  const names = Object.fromEntries(list.map((s) => [s.id, s.name]));
  let chosen = [...cur.states];
  const tier = h('select', { id: 'etier' }, [1, 2, 3].map((t) => h('option', { value: t, selected: t === cur.tier }, TIER_NAMES[t])));
  const chips = h('div', { class: 'chips' });
  const renderChips = () => chips.replaceChildren(...(chosen.length ? chosen.map((s) => h('span', { class: 'chip' }, names[s] ?? s,
    h('button', { type: 'button', 'aria-label': `Remove ${names[s] ?? s}`, onclick: () => { chosen = chosen.filter((x) => x !== s); renderChips(); } }, '×'))) : [h('span', { class: 'muted small' }, 'No states chosen')]));
  renderChips();
  const add = stateSelect(list, { id: 'eadd', 'aria-label': 'Add a state' });
  add.addEventListener('change', () => {
    if (add.value && !chosen.includes(add.value)) chosen.push(add.value);
    add.value = '';
    renderChips();
  });
  const reason = h('input', { id: 'ereason', maxlength: 200, placeholder: 'e.g. swap requested by email, upgrade paid in Stripe' });
  const save = h('button', { class: 'btn primary', type: 'button', onclick: () => change({ tier: Number(tier.value), states: chosen }, save) }, 'Save plan and states');
  const revoke = h('button', { class: cur.revoked ? 'btn' : 'btn danger', type: 'button', onclick: async () => {
    const to = !cur.revoked;
    if (!(await confirmDialog(to ? 'Revoke this license?' : 'Restore this license?', to
      ? 'No new map downloads or restores with this code. Maps already on the phone keep working offline.'
      : 'The code works again for downloads and restores.', { ok: to ? 'Revoke' : 'Restore', danger: to }))) return;
    change({ revoked: to }, revoke);
  } }, cur.revoked ? 'Un-revoke' : 'Revoke');
  const change = (patch, btn) => busy(btn, async () => {
    const r = await api('license/update', { code, reason: reason.value, ...patch });
    flash(r.unchanged ? 'Nothing changed.' : 'Saved.');
    showLicense(el, { ...(await api(`license?q=${encodeURIComponent(code)}`)) });
  });
  return h('div', {},
    h('h3', {}, 'Change'),
    h('label', { for: 'etier' }, 'Plan (upgrade or downgrade)'), tier,
    h('label', { for: 'eadd' }, 'States (for 1- and 5-state plans)'), chips, add,
    h('p', { class: 'muted small' }, 'To swap a state: remove it (×), add the new one, then save. The phone picks up the change on its next restore; downloads follow it at once.'),
    h('label', { for: 'ereason' }, 'Reason (optional, goes in the audit log)'), reason,
    h('div', { class: 'row end' }, revoke, save));
}

// ---------- tabs ----------

async function show(tab) {
  for (const b of document.querySelectorAll('#tabs button')) b.setAttribute('aria-selected', String(b.dataset.tab === tab));
  $('#banner').hidden = true;
  main.replaceChildren(h('p', { class: 'muted' }, 'Loading…'));
  try {
    history.replaceState(null, '', `#${tab}`);
  } catch { /* ignore */ }
  try {
    await views[tab]();
  } catch (e) {
    main.replaceChildren(h('p', { class: 'muted' }, explain(e)));
    if (e.message === 'session') showError(e);
  }
}

$('#tabs').addEventListener('click', (e) => {
  const tab = e.target.closest('button')?.dataset.tab;
  if (tab) show(tab);
});

api('me').then((r) => { $('#who').textContent = r.email; }).catch(() => {});
const start = location.hash.slice(1);
show(Object.hasOwn(views, start) ? start : 'dashboard');
