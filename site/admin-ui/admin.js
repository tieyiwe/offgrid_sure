// OffgridSure owner admin (served by site/admin.js after the Cloudflare Access check).
// Every value goes on the page as text nodes (never parsed as HTML).

const $ = (sel) => document.querySelector(sel);
const main = $('#main');

const SVG_TAGS = new Set(['svg', 'g', 'rect', 'line', 'path', 'text', 'circle', 'polyline']);

/** h('div', { class: 'x', onclick }, 'text', child); SVG tags get the SVG namespace. */
function h(tag, attrs = {}, ...children) {
  const el = SVG_TAGS.has(tag) ? document.createElementNS('http://www.w3.org/2000/svg', tag) : document.createElement(tag);
  for (const [k, v] of Object.entries(attrs ?? {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.setAttribute('class', v);
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v); // CSSOM: allowed by the CSP, unlike style=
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
  'send-failed': 'The mail server refused or did not answer. People who already got it are marked as sent; press again in a few minutes to continue.',
  'already-sending': 'This email is already being sent (another tab or a double click). Wait a minute and press again.',
  'changed-meanwhile': 'This was changed while you were looking at it (for example the customer restored on a phone). Reload and try again.',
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

// ---------- charts (plain SVG: the admin's CSP allows no chart library) ----------

const num = (n) => new Intl.NumberFormat().format(n);
const usd = (m) => (m?.usd ?? Object.values(m ?? {})[0] ?? 0);
const shortDay = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
const PLAN_SERIES = [['1', 'Essential', 's1', 'var(--series-1)'], ['2', 'Family', 's2', 'var(--series-2)'], ['3', 'Nationwide', 's3', 'var(--series-3)'], ['free', 'Free / disaster unlock', 's0', 'var(--series-other)']];

const tip = $('#tooltip');
/** Shows the shared tooltip next to the pointer: title + [label, value] rows. */
function showTip(e, title, rows) {
  tip.replaceChildren(h('div', { class: 't-title' }, title), ...rows.map(([l, v]) => h('div', { class: 't-row' }, h('span', {}, l), h('b', {}, v))));
  tip.hidden = false;
  const x = Math.min(e.clientX + 14, window.innerWidth - tip.offsetWidth - 8);
  const y = Math.max(8, e.clientY - tip.offsetHeight - 12);
  Object.assign(tip.style, { left: `${x}px`, top: `${y}px` });
}
const hideTip = () => { tip.hidden = true; };

/** Change vs the previous period, as a small coloured chip (none when there is no baseline). */
function delta(cur, prev) {
  if (!prev) return cur ? h('span', { class: 'delta flat' }, 'new') : null;
  const pct = Math.round(((cur - prev) / prev) * 100);
  return h('span', { class: `delta ${pct > 0 ? 'up' : pct < 0 ? 'down' : 'flat'}` }, `${pct > 0 ? '▲' : pct < 0 ? '▼' : ''} ${Math.abs(pct)}%`);
}

/** A tiny trend line under a KPI. */
function sparkline(values) {
  const W = 120;
  const H = 34;
  const max = Math.max(1, ...values);
  const pts = values.map((v, i) => `${(i / Math.max(1, values.length - 1)) * W},${H - 3 - (v / max) * (H - 6)}`).join(' ');
  return h('svg', { class: 'spark', viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'none', 'aria-hidden': 'true' },
    h('polyline', { points: pts, fill: 'none', stroke: 'var(--series-1)', 'stroke-width': 2, 'vector-effect': 'non-scaling-stroke', 'stroke-linejoin': 'round' }));
}

function kpi(label, value, { sub, cur, prev, spark } = {}) {
  return h('div', { class: 'kpi' }, h('div', { class: 'label' }, label), h('div', { class: 'value' }, value),
    h('div', { class: 'sub' }, cur !== undefined ? delta(cur, prev) : null, sub ? h('span', {}, sub) : null), spark ? sparkline(spark) : null);
}

/** Axis top and step: 4 even steps of 1, 2 or 5 × 10ⁿ (whole numbers for counts). */
function niceScale(v) {
  const raw = Math.max(v, 4) / 4;
  const p = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * p).find((m) => m >= raw && (m >= 1 ? Number.isInteger(m) : true));
  return step * 4;
}

/**
 * Daily bar chart. series: [{ name, values, color }] stacked bottom-up (one series = plain bars).
 * Hovering a day shows every series' value; the hit area is the whole column.
 */
function barChart(days, series, { format = num, height = 220, label = 'Chart', xLabel = shortDay, width } = {}) {
  // Drawn at the real on-screen width, so text stays the same size on a phone and a desktop.
  const W = width ?? Math.max(300, Math.min(1100, main.clientWidth - (window.innerWidth >= 960 ? 40 : 36)));
  const H = W < 500 ? Math.round(height * 0.8) : height;
  const L = 44;
  const B = 22;
  const T = 8;
  const totals = days.map((_, i) => series.reduce((s, x) => s + x.values[i], 0));
  const max = niceScale(Math.max(...totals, 0));
  const step = (W - L) / days.length;
  const bw = Math.max(2, Math.min(26, step - (days.length > 40 ? 1 : 3)));
  const y = (v) => H - B - (v / max) * (H - B - T);
  const svg = h('svg', { class: 'chart', viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': label });
  for (let g = 0; g <= 4; g++) {
    const v = (max / 4) * g;
    svg.append(h('line', { class: 'gridline', x1: L, x2: W, y1: y(v), y2: y(v) }),
      h('text', { class: 'axis', x: L - 8, y: y(v) + 4, 'text-anchor': 'end' }, format(v)));
  }
  const every = Math.ceil(days.length / Math.max(3, Math.floor((W - L) / 80)));
  days.forEach((d, i) => {
    const x = L + i * step + (step - bw) / 2;
    const col = h('g', { class: 'col' });
    let base = 0;
    series.forEach((s, si) => {
      const v = s.values[i];
      if (!v) return;
      const top = base + v;
      const isTop = !series.slice(si + 1).some((n) => n.values[i]);
      const y0 = y(base);
      const y1 = y(top);
      // Rounded data end only on the top segment; a 2px surface gap between stacked segments.
      const hgt = Math.max(1, y0 - y1 - (base ? 2 : 0));
      if (isTop && hgt > 4) {
        const r = Math.min(4, bw / 2);
        col.append(h('path', { class: 'bar', fill: s.color, d: `M${x},${y1 + hgt}V${y1 + r}Q${x},${y1} ${x + r},${y1}H${x + bw - r}Q${x + bw},${y1} ${x + bw},${y1 + r}V${y1 + hgt}Z` }));
      } else {
        col.append(h('rect', { class: 'bar', fill: s.color, x, y: y1, width: bw, height: hgt }));
      }
      base = top;
    });
    const hit = h('rect', { class: 'hit', x: L + i * step, y: T, width: step, height: H - B - T });
    hit.addEventListener('pointermove', (e) => showTip(e, xLabel(d), series.length > 1
      ? [...series.map((s) => [s.name, format(s.values[i])]), ['Total', format(totals[i])]]
      : [[series[0].name, format(series[0].values[i])]]));
    hit.addEventListener('pointerleave', hideTip);
    col.append(hit);
    svg.append(col);
    if (i % every === 0 || i === days.length - 1) svg.append(h('text', { class: 'axis', x: L + i * step + step / 2, y: H - 5, 'text-anchor': 'middle' }, xLabel(d)));
  });
  return svg;
}

const legend = (items) => h('div', { class: 'legend' }, items.map(([name, cls]) => h('span', {}, h('i', { class: cls }), name)));

/** Ranked list with proportional bars (pages, countries, devices). */
function barList(items, { empty = 'No data yet.', total } = {}) {
  if (!items?.length) return h('p', { class: 'muted small' }, empty);
  const max = Math.max(...items.map((i) => i.n));
  const sum = total ?? items.reduce((s, i) => s + i.n, 0);
  return h('ul', { class: 'bars' }, items.map((i) => h('li', {},
    h('span', { class: 'name', title: i.label }, i.label),
    h('span', { class: 'num' }, num(i.n), h('span', { class: 'muted small' }, sum ? `  ${Math.round((i.n / sum) * 100)}%` : '')),
    h('div', { class: 'track' }, h('div', { class: 'fill', style: { width: `${(i.n / max) * 100}%` } })))));
}

/** Visit → app → checkout → paid, each as a share of visits. */
function funnel(steps) {
  const top = steps[0]?.n || 0;
  return h('div', { class: 'funnel' }, steps.map((s, i) => h('div', { class: 'step' },
    h('span', {}, s.label),
    h('div', { class: 'track' }, h('div', { class: 'fill', style: { width: `${top ? Math.max(1.5, (s.n / top) * 100) : 0}%` } })),
    h('span', { class: 'num' }, num(s.n), h('small', {}, i === 0 ? '' : top ? `${((s.n / top) * 100).toFixed(1)}% of visits` : '—')))));
}

/** Sales per day (owner's time zone) from the dashboard's Stripe summary. */
function salesSeries(daily, days) {
  return { count: days.map((d) => daily?.[d]?.count ?? 0), cents: days.map((d) => usd(daily?.[d]?.revenue)) };
}
const lastDays = (n) => Array.from({ length: n }, (_, i) => {
  const d = new Date(Date.now() - (n - 1 - i) * 86_400_000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
});
const tzParam = () => `tz=${new Date().getTimezoneOffset()}`;

// ---------- views ----------

const views = {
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
      h('label', { class: 'inline' }, h('input', { type: 'radio', name: 'nkind', value: k, checked: k === kind, onchange: () => setKind(k) }), ` ${v.who}`)));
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
    let pendingId = null;
    const go = h('button', { class: 'btn primary', type: 'button', onclick: async () => {
      const n = kind === 'service' ? d.buyers : d.audience;
      if (!current && !(await confirmDialog(kind === 'service' ? 'Send this service notice to all buyers?' : 'Send this news to everyone who opted in?',
        `${n ?? '?'} people will get this email. It goes out in groups of 40: press "Send next group" until it says done.`, { ok: 'Start sending' }))) return;
      busy(go, async () => {
        // A new campaign gets its id here, so a retried first press continues it instead of starting over.
        pendingId ??= crypto.randomUUID();
        const r = await api('news/send', current ? { id: current } : { newId: pendingId, subject: subject.value, body: text.value, kind });
        pendingId = null;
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

// ---------- playbooks (SOPs): how to handle what comes up ----------

const ol = (...items) => h('ol', {}, items.map((i) => h('li', {}, i)));
const ul = (...items) => h('ul', {}, items.map((i) => h('li', {}, i)));
const h4 = (t) => h('h4', {}, t);
const p = (...t) => h('p', {}, ...t);

/** [title, one-line summary, body]. Keep in step with how the app and site/api.js actually work. */
const PLAYBOOKS = [
  ['How restoring a purchase works', 'What the customer sees, and what happens behind the scenes', [
    h4('The restore code'),
    p('Every purchase gets a restore code like ABCD-EFGH-JKMN. It is printed on the Stripe receipt email (“OffgridSure – Essential. Restore code: …”). The code is the purchase: there are no accounts or passwords.'),
    h4('Right after paying'),
    ol('The customer picks a state, taps a plan and pays on Stripe.',
      'Stripe sends them back to the app, which claims the purchase on that phone automatically (the phone takes one of the plan’s phone slots).',
      'The app offers “Download the <state> map now”. If the phone lost signal on the way back, the app retries the next time it opens.'),
    h4('On a new phone, or after reinstalling the app'),
    ol('In the app: Plans → “I have a restore code”.',
      'Type the code from the receipt → Unlock.',
      'If the plan still has a free phone slot, the phone is added and the maps can be downloaded again.',
      'If all slots are taken (Essential 1 phone, Family 5, Nationwide 10), the app lists the phones on the code and asks which one to replace. Replacing is allowed 3 times per 30 days, so a shared code can’t keep kicking other phones out.'),
    h4('Lost the code'),
    ol('In the app: Plans → “I have a restore code” → “Lost your code?”.',
      'They enter the email they paid with. If a purchase exists, Stripe re-sends the original receipt (with the code). The app shows the same message either way, so nobody can find out who bought.',
      'Nothing arrives? Ask them to check spam/promotions, and whether they paid with another email (Apple Pay / Google Pay can use a different one).'),
    h4('Copies of a phone are shut out'),
    p('Each phone slot has an unlock key that changes every time the phone refreshes it (automatically, before a download, at most once a day). Keys run out after 14 days and renew by themselves when the phone is online. If someone copies a phone’s app data to a second phone, whichever refreshes first keeps the slot; the other gets “Your plan was moved to another phone” and must enter the code, which uses one of the 3 moves per 30 days. So a copied phone can’t keep downloading for free.'),
    h4('What never breaks'),
    p('Maps already on a phone keep working offline forever, even if the code is revoked, refunded or moved to another phone. Restoring only matters for new downloads and map updates.'),
  ]],
  ['Customer can’t restore', 'Ticket: “Restore code doesn’t work”', [
    ol('Open Licenses and search the code (or the Stripe payment id pi_… if they only have the receipt).',
      h('span', {}, h('strong', {}, 'Not found: '), 'check the code with them (no O, I, L, 0 or 1 in codes). Search Stripe by their email; the receipt description shows the code.'),
      h('span', {}, h('strong', {}, 'Revoked: '), 'the purchase was refunded or disputed. Only un-revoke if the refund was a mistake.'),
      h('span', {}, h('strong', {}, '“Paid, but never activated”: '), 'fine, the code works: ask them to enter it again with signal.'),
      h('span', {}, h('strong', {}, 'Phones full: '), 'look at the Phones list. Either they pick a phone to replace in the app, or press “Reset phones” (clears all slots and the 30-day move counter).'),
      h('span', {}, h('strong', {}, 'Move limit reached (3 in 30 days): '), 'if genuine (lost phone, repairs), press “Reset phones” or add 1 extra phone.'),
      'Set the ticket to Resolved (the customer gets the “solved, please try again” email).'),
  ]],
  ['Paid, but no maps', 'Ticket: “Paid but no maps / payment problem”', [
    ol('Find the payment in Stripe by their email (Stripe dashboard → Payments → search). Note the restore code in the description.',
      'Open Licenses → search the code. “Paid, but never activated” means the phone never finished claiming it (signal dropped after paying).',
      'Reply with their restore code and the steps: Plans → “I have a restore code” → enter code → Unlock → download.',
      'Charged twice? Refund the duplicate in Stripe (the license of the refunded payment is revoked automatically; the other keeps working).',
      'Resolve the ticket.'),
  ]],
  ['Map won’t download', 'Ticket: “Map won’t download”', [
    ol('Check Maps: is that state Published? If it shows Missing, the map isn’t built yet: tell them it’s coming, keep the ticket Waiting.',
      'Check their license (code in the ticket): is the state in their plan? Essential = 1 state, Family = 5. Add or swap the state in the license if they picked the wrong one.',
      'Revoked or “phone removed”: see “Customer can’t restore”.',
      'Otherwise it’s usually the phone: not enough free storage (maps are 100 MB–1 GB+), the browser cleared site data, or a weak connection. Ask them to free space, stay on Wi-Fi, keep the app open until it finishes, and try again (downloads resume).',
      'Resolve when it works.'),
  ]],
  ['Handling a support ticket', 'Status meanings and the resolved email', [
    ul(h('span', {}, h('strong', {}, 'New: '), 'just arrived (you also get an email at info@offgridsure.com).'),
      h('span', {}, h('strong', {}, 'Open: '), 'you’re working on it.'),
      h('span', {}, h('strong', {}, 'Waiting on customer: '), 'you asked them something (reply by tapping their email in the ticket).'),
      h('span', {}, h('strong', {}, 'Resolved: '), 'fixed. Saving with “Email the customer” ticked sends, in their language: the issue is solved, please try again, and contact us if it persists. Sent once per resolve.'),
      h('span', {}, h('strong', {}, 'Closed: '), 'done with no email (spam, duplicates, no answer).')),
    p('Add a private note each time you change something (what you checked, what you changed): it shows in the ticket history and helps if they write again. Delete a ticket if the customer asks for their data to be removed. The privacy policy promises tickets are deleted within 12 months: once a month, delete closed or resolved tickets older than that.'),
  ]],
  ['Refund a purchase', 'From the Stripe dashboard', [
    ol('Stripe dashboard → Payments → find the payment (Licenses tab shows the link) → Refund.',
      'A full refund revokes the license automatically (no new downloads; maps already downloaded keep working offline).',
      'Partial refund (e.g. downgrade Family → Essential): refund the difference, then in Licenses change the plan and pick the states.',
      'Note the reason in the license’s Reason box when you change anything; it goes in the audit log.'),
  ]],
  ['New phone, lost or stolen phone', 'Phones on a license', [
    ol('Customer enters the restore code on the new phone. If slots are full, the app lets them replace the old phone (3 moves per 30 days).',
      'Lost or stolen phone: open the license → “Reset phones”. Only phones that enter the code again get downloads.',
      'Family or business with more phones than the plan allows: add extra phones in the license (comp) or suggest the next plan.'),
  ]],
  ['Disaster unlock', 'Free downloads for a declared disaster', [
    ol('Disaster unlock → pick the state, number of days (e.g. 30) and the disaster name (e.g. FEMA DR-4834).',
      'Within about a minute, everyone can download that state’s map without paying. Prices never change.',
      'Optional: publish an announcement (Settings) so people know.',
      'End it early with “End now”, or let it expire.'),
  ]],
  ['Free codes (press, partners, giveaways)', 'Comp licenses', [
    ol('Free codes → choose the plan and how many → add a note for yourself (who it’s for).',
      'Send the code. In the app: Plans → “I have a restore code” → enter it → Unlock.',
      'Revoke a code from Licenses if it’s abused.'),
  ]],
  ['Turning payments on or off', 'Do this with Claude: three changes must happen together', [
    p('Payments need three changes at the same moment: the app built with the Plans screen, PAYMENTS on for the server, and the direct packs.offgridsure.com download address disconnected (otherwise maps stay downloadable for free).'),
    ol('Ask Claude to “turn on payments”.', 'After it’s live, do one real Essential purchase, check the map downloads and the receipt shows the restore code, then refund it.',
      'Emergency stop: Settings → “Turn payments OFF” makes every map free immediately.'),
  ]],
  ['Turning on visitor analytics', 'One-time: lets the admin read the anonymous counts', [
    ol('Cloudflare dashboard → My Profile (top right) → API Tokens → Create Token → Create Custom Token.',
      'Name: “OffgridSure admin analytics”. Permissions: Account → Account Analytics → Read. Account resources: your account. Create, then copy the token.',
      'Workers & Pages → offgridsure-web → Settings → Variables and Secrets → Add → Type: Secret → Name CF_ANALYTICS_TOKEN → paste → Deploy.',
      'Open Analytics here. Counts start from the moment the new version went live (no history before that).'),
    p('What’s counted: visits and page views, app loads, map downloads (with plan), checkouts, restores and support requests, with country, US state and device type. Never IP addresses, cookies, precise location or anything about a person.'),
  ]],
  ['Sending an email to buyers', 'Service notice vs news', [
    ul(h('span', {}, h('strong', {}, 'Service notice: '), 'facts about what they bought (map updates, outages, policy changes). Goes to all buyers. Must not sell anything.'),
      h('span', {}, h('strong', {}, 'News: '), 'promotion (new states, offers). Only to buyers who ticked the news box, with unsubscribe link and your postal address (required by US law).')),
    ol('Email → choose the kind → subject and message → “Send me a test” first.', 'Send; it goes out in groups of 40: press “Send next group” until it says done.'),
  ]],
];

// ---------- overview, analytics, tickets, playbooks ----------

const ISSUE_NAMES = {
  download: 'Map won’t download', restore: 'Restore code doesn’t work', payment: 'Paid but no maps / payment', phones: 'New phone / too many phones',
  search: 'Can’t find an address', gps: 'Location is wrong', route: 'Directions problem', offline: 'Doesn’t work offline', other: 'Other',
};
const STATUS = {
  new: ['New', 'warn'], open: ['Open', 'info'], waiting: ['Waiting on customer', 'neutral'], resolved: ['Resolved', 'ok'], closed: ['Closed', 'neutral'],
};
const statusPill = (s) => pill(...(STATUS[s] ?? [s, 'neutral']));
const ago = (iso) => {
  const m = Math.round((Date.now() - Date.parse(iso)) / 60_000);
  if (!Number.isFinite(m)) return '';
  if (m < 60) return `${Math.max(1, m)} min ago`;
  if (m < 48 * 60) return `${Math.round(m / 60)} h ago`;
  return `${Math.round(m / 1440)} days ago`;
};

/** Keeps the sidebar's open-ticket count fresh. */
async function refreshTicketBadge(list) {
  try {
    const tickets = list ?? (await api('tickets')).tickets;
    const open = tickets.filter((t) => t.status === 'new' || t.status === 'open').length;
    const b = $('#ticket-badge');
    b.textContent = String(open);
    b.hidden = !open;
  } catch { /* badge is optional */ }
}

const PLAN_NAMES = { 1: 'Essential', 2: 'Family', 3: 'Nationwide', free: 'Free (payments off)', unlock: 'Disaster unlock', '': '—' };

Object.assign(views, {
  async dashboard() {
    const [d, a, t] = await Promise.all([
      api(`dashboard?${tzParam()}`),
      api(`analytics?days=30&${tzParam()}`).catch(() => null),
      api('tickets').catch(() => null),
    ]);
    const days = lastDays(30);
    const sales = d.sales.error ? null : salesSeries(d.sales.daily, days);
    const u = a?.usage?.configured && !a.usage.error ? a.usage : null;
    const openTickets = t ? t.tickets.filter((x) => x.status === 'new' || x.status === 'open') : [];
    if (t) refreshTicketBadge(t.tickets);
    const w = d.sales.windows;
    const out = [h('div', { class: 'kpis' },
      kpi('Revenue · 30 days', sales ? moneyMap(w.d30.revenue) : '—', { sub: sales ? `${money(usd(w.today.revenue), 'usd')} today` : 'Stripe not reachable', spark: sales?.cents }),
      kpi('Sales · 30 days', sales ? num(w.d30.count) : '—', { sub: sales ? `${num(w.all.count)} all time` : '', spark: sales?.count }),
      kpi('Visits · 30 days', u ? num(u.totals.visit) : '—', u ? { cur: u.totals.visit, prev: u.previousComplete ? u.previous.visit : undefined, sub: 'vs previous 30 days', spark: u.series.visit } : { sub: a?.usage?.configured === false ? 'Set up analytics in Settings' : 'Not available' }),
      kpi('Open tickets', t ? num(openTickets.length) : '—', { sub: t ? `${num(t.tickets.length)} total` : '' }),
    )];
    if (sales) {
      out.push(h('div', { class: 'card' },
        h('div', { class: 'card-head' }, h('h2', {}, 'Revenue per day'), h('span', { class: 'muted small' }, 'Last 30 days, your time zone')),
        barChart(days, [{ name: 'Revenue', values: sales.cents, color: 'var(--series-1)' }], { format: (c) => money(c, 'usd').replace(/\.00$/, ''), label: 'Revenue per day, last 30 days' })));
    } else {
      out.push(h('div', { class: 'card' }, h('h2', {}, 'Sales'), h('p', { class: 'muted' }, d.sales.error === 'stripe-not-configured' ? 'Stripe key not set.' : 'Stripe is unreachable right now.')));
    }
    const pay = d.payments;
    const statusCard = h('div', { class: 'card' },
      h('div', { class: 'card-head' }, h('h2', {}, 'Store status'),
        h('span', { class: 'row' }, pill(`Payments ${pay.effective.toUpperCase()}`, pay.effective === 'on' ? 'ok' : 'warn'),
          d.unlocks ? pill(`${d.unlocks} disaster unlock${d.unlocks > 1 ? 's' : ''}`, 'info') : null)),
      h('p', { class: 'muted small' }, pay.override ? 'Payments set here in the admin.' : 'Payments follow the site setting (PAYMENTS).'),
      setupList(d.setup));
    const l = d.licenses;
    const licCard = h('div', { class: 'card' }, h('h2', {}, 'Licenses'),
      h('div', { class: 'grid' },
        stat('Active', num(l.active), `${l.revoked} revoked · ${l.comp} free`),
        ...[1, 2, 3].map((n) => stat(TIER_NAMES[n], num(l.byTier[n]), l.active ? `${Math.round((l.byTier[n] / l.active) * 100)}% of active` : ''))),
      !d.sales.error ? h('div', { class: 'grid', style: { marginTop: '.75rem' } },
        stat('Refunds · 30 days', num(d.sales.refunds.d30), `${d.sales.refunds.all} all time · ${moneyMap(d.sales.refunds.amount)}`),
        stat('Disputes', num(d.sales.disputes.all), d.sales.disputes.open ? `${d.sales.disputes.open} need a response` : 'none open')) : null,
      l.truncated || l.unread ? h('p', { class: 'muted small' }, 'Counts are partial (very many licenses).') : null);
    out.push(h('div', { class: 'cols' }, statusCard, licCard));
    if (openTickets.length) {
      out.push(h('div', { class: 'card' }, h('div', { class: 'card-head' }, h('h2', {}, 'Tickets waiting for you'), h('a', { href: '#tickets', onclick: (e) => { e.preventDefault(); show('tickets'); } }, 'All tickets →')),
        h('ul', { class: 'list' }, openTickets.slice(0, 5).map((x) => h('li', {},
          h('span', {}, h('button', { class: 'btn small', onclick: () => openTicket(x.id) }, x.id), ' ', ISSUE_NAMES[x.issue] ?? x.issue),
          h('span', { class: 'row small muted' }, statusPill(x.status), ago(x.created)))))));
    }
    out.push(h('p', { class: 'muted small' }, !d.sales.error ? `Sales from Stripe, updated ${fmtDate(d.sales.at)}. New payments can take a minute to appear.` : ''));
    main.replaceChildren(...out);
  },

  async analytics() {
    let days = Number(sessionStorage.getItem('og-days')) || 30;
    const body = h('div');
    const seg = h('div', { class: 'seg', role: 'group', 'aria-label': 'Period' }, [7, 30, 90].map((n) => h('button', { type: 'button', 'aria-pressed': String(n === days), onclick: () => {
      days = n;
      try { sessionStorage.setItem('og-days', String(n)); } catch { /* ignore */ }
      for (const b of seg.children) b.setAttribute('aria-pressed', String(b.textContent === `${n} days`));
      load();
    } }, `${n} days`)));
    $('#page-actions').replaceChildren(seg);
    const load = async () => {
      body.replaceChildren(h('p', { class: 'muted' }, 'Loading…'));
      try {
        renderAnalytics(body, await api(`analytics?days=${days}&${tzParam()}`), days);
      } catch (e) {
        body.replaceChildren(h('p', { class: 'muted' }, explain(e)));
      }
    };
    main.replaceChildren(liveCard(), body);
    await load();
  },

  async tickets() {
    const { tickets } = await api('tickets');
    refreshTicketBadge(tickets);
    let filter = sessionStorage.getItem('og-tf') || 'active';
    const FILTERS = { active: ['Needs action', (t) => t.status === 'new' || t.status === 'open'], waiting: ['Waiting on customer', (t) => t.status === 'waiting'],
      resolved: ['Resolved', (t) => t.status === 'resolved' || t.status === 'closed'], all: ['All', () => true] };
    const table = h('div');
    const bar = h('div', { class: 'filters' });
    const render = () => {
      bar.replaceChildren(...Object.entries(FILTERS).map(([k, [name, fn]]) => h('button', { type: 'button', 'aria-pressed': String(k === filter), onclick: () => {
        filter = k;
        try { sessionStorage.setItem('og-tf', k); } catch { /* ignore */ }
        render();
      } }, `${name} (${tickets.filter(fn).length})`)));
      const rows = tickets.filter(FILTERS[filter][1]);
      table.replaceChildren(rows.length ? h('div', { class: 'scroll' }, h('table', {},
        h('thead', {}, h('tr', {}, h('th', {}, 'Ticket'), h('th', {}, 'Issue'), h('th', {}, 'Customer'), h('th', {}, 'Status'), h('th', {}, 'Received'))),
        h('tbody', {}, rows.map((x) => h('tr', { class: 'clickable', tabindex: 0, onclick: () => openTicket(x.id), onkeydown: (e) => { if (e.key === 'Enter') openTicket(x.id); } },
          h('td', { class: 'mono' }, x.id), h('td', {}, ISSUE_NAMES[x.issue] ?? x.issue), h('td', { class: 'small' }, x.email),
          h('td', {}, statusPill(x.status)), h('td', { class: 'small muted' }, fmtDate(x.created)))))))
        : h('div', { class: 'empty' }, filter === 'active' ? 'Nothing needs your attention. 🎉' : 'No tickets here.'));
    };
    render();
    main.replaceChildren(h('div', { class: 'card' }, bar, table),
      h('p', { class: 'muted small' }, 'Customers send these from Contact support in the app. You also get an email at info@offgridsure.com for each new one. See Playbooks → Handling a support ticket.'));
  },

  async playbooks() {
    main.replaceChildren(h('p', { class: 'muted' }, 'Step-by-step guides for the things that come up. Tap one to open it.'),
      h('div', { class: 'sop-list' }, PLAYBOOKS.map(([title, summary, steps], i) => h('details', { class: 'sop', open: i === 0 },
        h('summary', {}, h('span', {}, title, h('small', {}, summary))),
        h('div', { class: 'sop-body' }, steps)))));
  },
});

// ---------- live: the last 30 minutes, refreshed every minute ----------

let liveTimer;
const hhmm = (iso) => new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
const EVENT_NAMES = { page: 'Viewed', app: 'Opened the app', download: 'Started a map download', checkout: 'Opened checkout', claim: 'Unlocked a purchase', restore: 'Used a restore code', support: 'Sent a support request' };

/** The "Live now" card: fills `card` and refreshes it every 60 s while the Analytics tab is open. */
function liveCard() {
  const card = h('div', { class: 'card live' }, h('p', { class: 'muted small' }, 'Loading live activity…'));
  const load = async () => {
    if (document.hidden) return; // no polling in a background tab
    let d;
    try {
      d = await api('live');
    } catch (e) {
      card.replaceChildren(h('p', { class: 'muted small' }, explain(e)));
      return;
    }
    if (!d.configured || d.error) {
      card.replaceChildren(h('div', { class: 'card-head' }, h('h2', {}, h('span', { class: 'live-dot off' }), 'Live now')),
        h('p', { class: 'muted small' }, d.configured ? 'Live counts are unavailable right now.' : 'Connect visitor analytics to see live activity (Playbooks → Turning on visitor analytics).'));
      return;
    }
    card.replaceChildren(
      h('div', { class: 'card-head' }, h('h2', {}, h('span', { class: 'live-dot' }), 'Live now'), h('span', { class: 'muted small' }, `Updated ${hhmm(d.at)} · refreshes every minute`)),
      h('div', { class: 'live-grid' },
        h('div', {},
          h('div', { class: 'live-big' }, num(d.now.views)),
          h('div', { class: 'muted small' }, 'pages and app opens in the last 5 minutes'),
          h('div', { class: 'row small', style: { marginTop: '.5rem' } }, pill(`${num(d.now.visits)} new visits`, 'info'), d.now.actions ? pill(`${num(d.now.actions)} actions`, 'ok') : null),
          h('h3', {}, 'Where, last 5 minutes'), barList(d.places, { empty: 'Nobody right now.' }),
          d.devices.length ? [h('h3', {}, 'On'), barList(d.devices)] : null),
        h('div', {},
          h('div', { class: 'muted small', style: { marginBottom: '.4rem' } }, `Last 30 minutes · ${num(d.last30.views)} views, ${num(d.last30.visits)} visits`),
          barChart(d.minutes, [{ name: 'Views', values: d.views, color: 'var(--series-1)' }], { height: 150, label: 'Views per minute, last 30 minutes', xLabel: hhmm, width: window.innerWidth >= 900 ? Math.max(300, Math.round((main.clientWidth - 60) * 0.64)) : undefined }),
          h('h3', {}, 'Latest activity'),
          d.feed.length ? h('ul', { class: 'feed' }, d.feed.map((f) => h('li', {},
            h('span', { class: 'when' }, hhmm(f.t)),
            h('span', {}, `${EVENT_NAMES[f.event] ?? f.event}${f.event === 'page' || f.event === 'download' ? ` ${f.detail}` : ''}`),
            h('span', { class: 'muted' }, `${f.where} · ${f.device}`))))
            : h('p', { class: 'muted small' }, 'No activity in the last 30 minutes.'))),
      h('p', { class: 'muted small' }, 'Counts what reaches the server: website pages, the app opened online, downloads, checkouts. People using the installed app offline are not seen (by design). New activity shows within about a minute.'));
  };
  load();
  clearInterval(liveTimer);
  liveTimer = setInterval(load, 60_000);
  return card;
}

function renderAnalytics(el, a, days) {
  const out = [];
  const u = a.usage;
  const dayList = u?.days ?? lastDays(days);
  const sales = a.sales.error ? null : salesSeries(a.sales.daily, dayList);
  const salesTotal = sales ? sales.count.reduce((s, v) => s + v, 0) : 0;
  const revenueTotal = sales ? sales.cents.reduce((s, v) => s + v, 0) : 0;
  if (!u?.configured) {
    out.push(h('div', { class: 'notebox' }, h('strong', {}, 'Visitor counts aren’t connected yet. '),
      'Sales below come from Stripe. To see visits, devices, where people come from and map downloads, add the CF_ANALYTICS_TOKEN secret (see Playbooks → Turning on visitor analytics).'));
  } else if (u.error) {
    out.push(h('div', { class: 'warnbox' }, u.error === 'stats-token-refused' ? 'Cloudflare refused the analytics token: check it has Account Analytics: Read.' : 'Visitor counts are unavailable right now. Try again in a minute.'));
  }
  const ok = u?.configured && !u.error;
  const prev = (k) => (ok && u.previousComplete ? u.previous[k] : undefined);
  out.push(h('div', { class: 'kpis' },
    kpi('Visits', ok ? num(u.totals.visit) : '—', ok ? { cur: u.totals.visit, prev: prev('visit'), spark: u.series.visit, sub: `${num(u.totals.page)} page views` } : {}),
    kpi('Map downloads', ok ? num(u.totals.download) : '—', ok ? { cur: u.totals.download, prev: prev('download'), spark: u.series.download } : {}),
    kpi('Sales', sales ? num(salesTotal) : '—', sales ? { sub: money(revenueTotal, 'usd'), spark: sales.count } : {}),
    kpi('Visit → sale', ok && u.totals.visit ? `${((salesTotal / u.totals.visit) * 100).toFixed(1)}%` : '—', { sub: 'share of visits that bought' })));
  if (ok) {
    out.push(h('div', { class: 'card' }, h('div', { class: 'card-head' }, h('h2', {}, 'Visits per day'), h('span', { class: 'muted small' }, `Last ${days} days`)),
      barChart(dayList, [{ name: 'Visits', values: u.series.visit, color: 'var(--series-1)' }], { label: 'Visits per day' })));
    const planSeries = PLAN_SERIES.map(([k, name, , color]) => ({ name, color, values: k === 'free' ? u.planSeries.free.map((v, i) => v + u.planSeries.unlock[i]) : u.planSeries[k] }));
    out.push(h('div', { class: 'card' }, h('div', { class: 'card-head' }, h('h2', {}, 'Map downloads per day, by plan'), h('span', { class: 'muted small' }, `${num(u.totals.download)} in ${days} days`)),
      legend(PLAN_SERIES.map(([, name, cls]) => [name, cls])),
      barChart(dayList, planSeries, { label: 'Map downloads per day by plan' }),
      h('div', { class: 'grid', style: { marginTop: '.9rem' } }, PLAN_SERIES.map(([k, name]) => stat(name, num(k === 'free' ? u.byPlan.free + u.byPlan.unlock : u.byPlan[k]))))));
    out.push(h('div', { class: 'card' }, h('h2', {}, 'From visit to purchase'),
      funnel([{ label: 'Visits', n: u.totals.visit }, { label: 'Opened the app', n: u.totals.app }, { label: 'Started checkout', n: u.totals.checkout }, { label: 'Bought', n: salesTotal }]),
      h('p', { class: 'muted small' }, 'Steps are counted separately (no tracking of individuals), so they show the overall picture, not one person’s path.')));
    const vf = u.visitsFrom;
    out.push(h('div', { class: 'cols' },
      h('div', { class: 'card' }, h('h2', {}, 'Where visits come from'), barList(vf.countries, { empty: 'No visits yet.' }),
        vf.usStates.length ? [h('h3', {}, 'US states'), barList(vf.usStates)] : null),
      h('div', { class: 'card' }, h('h2', {}, 'Devices'), barList(vf.devices, { empty: 'No visits yet.' }), h('h3', {}, 'Systems'), barList(vf.os))));
    out.push(h('div', { class: 'cols' },
      h('div', { class: 'card' }, h('h2', {}, 'Most downloaded maps'), barList(u.states, { empty: 'No downloads yet.' })),
      h('div', { class: 'card' }, h('h2', {}, 'Top pages'), barList(u.pages, { empty: 'No page views yet.' }))));
    out.push(h('div', { class: 'card' }, h('div', { class: 'card-head' }, h('h2', {}, 'Latest map downloads'), h('span', { class: 'muted small' }, 'Newest first, up to 100')),
      u.recentDownloads.length ? h('div', { class: 'scroll' }, h('table', {},
        h('thead', {}, h('tr', {}, h('th', {}, 'When'), h('th', {}, 'Map'), h('th', {}, 'Plan'), h('th', {}, 'From'), h('th', {}, 'Device'))),
        h('tbody', {}, u.recentDownloads.map((r) => h('tr', {}, h('td', { class: 'small' }, fmtDate(r.t)), h('td', {}, r.stateName), h('td', {}, PLAN_NAMES[r.plan] ?? r.plan),
          h('td', { class: 'small' }, r.where), h('td', { class: 'small' }, `${r.device} · ${r.os}`))))))
        : h('p', { class: 'muted small' }, 'No downloads yet. Note: while payments are off, maps download straight from packs.offgridsure.com and aren’t counted here.'),
      h('p', { class: 'muted small' }, 'To see the downloads of one customer, open their license (Licenses tab): each license keeps its last 50 downloads with time, map and phone.')));
    out.push(h('p', { class: 'muted small' }, `Anonymous counts: no cookies, IP addresses or personal data. Country and US state come from Cloudflare; device type from the browser. Updated ${fmtDate(u.at)}.`));
  }
  if (sales) {
    out.push(h('div', { class: 'card' }, h('div', { class: 'card-head' }, h('h2', {}, 'Sales per day'), h('span', { class: 'muted small' }, money(revenueTotal, 'usd'))),
      barChart(dayList, [{ name: 'Sales', values: sales.count, color: 'var(--series-1)' }], { label: 'Sales per day' })));
  }
  el.replaceChildren(...out);
}

async function openTicket(id) {
  await show('tickets');
  $('#page-title').textContent = `Ticket ${id}`;
  $('#page-actions').replaceChildren(h('button', { class: 'btn small', onclick: () => show('tickets') }, '← All tickets'));
  main.replaceChildren(h('p', { class: 'muted' }, 'Loading…'));
  try {
    const { ticket: t, mail } = await api(`ticket?id=${encodeURIComponent(id)}`);
    renderTicket(t, mail);
  } catch (e) {
    main.replaceChildren(h('p', { class: 'muted' }, explain(e)));
  }
}

function renderTicket(t, mail) {
  const status = h('select', { id: 'tstatus' }, Object.entries(STATUS).map(([k, [name]]) => h('option', { value: k, selected: k === t.status }, name)));
  const notify = h('input', { type: 'checkbox', id: 'tnotify', checked: true });
  const notifyRow = h('label', { class: 'inline' }, notify, ` Email the customer that it’s solved (${t.lang === 'fr' ? 'in French' : 'in English'})`);
  const syncNotify = () => { notifyRow.hidden = !(status.value === 'resolved' && t.status !== 'resolved'); };
  status.addEventListener('change', syncNotify);
  syncNotify();
  const note = h('textarea', { id: 'tnote', maxlength: 2000, placeholder: 'Private note for you (what you checked, what you changed)…' });
  const save = h('button', { class: 'btn primary', type: 'button', onclick: () => busy(save, async () => {
    const r = await api('ticket/update', { id: t.id, status: status.value, note: note.value, notify: notify.checked });
    const sentMsg = { sent: ' The customer was emailed.', 'send-failed': ' But the email could not be sent: reply from info@offgridsure.com instead.', 'mail-not-configured': ' Email isn’t set up, so the customer was not emailed.' }[r.mailed] ?? '';
    flash(r.unchanged ? 'Nothing changed.' : `Saved.${sentMsg}`, r.mailed && r.mailed !== 'sent' ? 'error' : 'ok');
    refreshTicketBadge();
    renderTicket(r.ticket, mail);
  }) }, 'Save');
  const del = h('button', { class: 'btn danger', type: 'button', onclick: async () => {
    if (!(await confirmDialog(`Delete ticket ${t.id}?`, 'The ticket and the customer’s email address are removed for good. Do this when the customer asks, or for spam.', { ok: 'Delete', danger: true }))) return;
    busy(del, async () => {
      await api('ticket/delete', { id: t.id });
      flash(`Ticket ${t.id} deleted.`);
      show('tickets');
    });
  } }, 'Delete');
  const app = t.app ?? {};
  const replyHref = `mailto:${t.email}?subject=${encodeURIComponent(`Re: your OffgridSure request ${t.id}`)}`;
  main.replaceChildren(h('div', { class: 'cols' },
    h('div', { class: 'card' },
      h('div', { class: 'card-head' }, h('h2', {}, ISSUE_NAMES[t.issue] ?? t.issue), statusPill(t.status)),
      t.issue === 'other' && t.issueOther ? h('p', {}, h('strong', {}, t.issueOther)) : null,
      h('div', { class: 'ticket-msg' }, t.message),
      h('dl', { class: 'kv', style: { marginTop: '1rem' } },
        h('dt', {}, 'From'), h('dd', {}, h('a', { href: replyHref }, t.email), ' ', h('span', { class: 'muted small' }, '(tap to reply)')),
        h('dt', {}, 'Received'), h('dd', {}, `${fmtDate(t.created)} · ${ago(t.created)}`),
        h('dt', {}, 'Language'), h('dd', {}, t.lang === 'fr' ? 'French' : 'English'),
        h('dt', {}, 'Restore code'), h('dd', {}, app.code ? h('button', { class: 'btn small', onclick: () => openLicense(app.code) }, app.code) : h('span', { class: 'muted' }, 'none on that phone')),
        h('dt', {}, 'Maps on phone'), h('dd', {}, app.maps?.length ? app.maps.join(', ') : h('span', { class: 'muted' }, 'none')),
        h('dt', {}, 'App version'), h('dd', {}, app.version ?? '—'))),
    h('div', { class: 'card' },
      h('h2', {}, 'Update'),
      h('label', { for: 'tstatus' }, 'Status'), status, h('div', { style: { marginTop: '.6rem' } }, notifyRow),
      h('label', { for: 'tnote' }, 'Note (optional, only you see it)'), note,
      !mail ? h('p', { class: 'muted small' }, 'Email isn’t set up (SMTP), so “resolved” emails can’t be sent.') : null,
      h('div', { class: 'row end' }, del, save),
      h('h3', {}, 'History'),
      h('ul', { class: 'timeline' }, (t.history ?? []).slice().reverse().map((e) => h('li', { class: e.action === 'status' ? 'status' : '' },
        h('div', {}, e.action === 'created' ? 'Ticket received' : e.action === 'status' ? `Status: ${STATUS[e.from]?.[0] ?? e.from} → ${STATUS[e.to]?.[0] ?? e.to}` : e.action === 'emailed' ? 'Customer emailed: issue solved' : e.note),
        h('div', { class: 'when' }, `${fmtDate(e.t)}${e.by && e.by !== 'customer' ? ` · ${e.by}` : ''}`)))))));
}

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
    downloadsLog(lic),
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

/** The license's latest map downloads (time, map, phone): for answering support quickly. */
function downloadsLog(lic) {
  const list = lic.downloads ?? [];
  return h('div', {},
    h('h3', {}, `Map downloads (${list.length})`),
    list.length ? h('div', { class: 'scroll' }, h('table', {},
      h('thead', {}, h('tr', {}, h('th', {}, 'When'), h('th', {}, 'Map'), h('th', {}, 'Phone'))),
      h('tbody', {}, list.map((d) => h('tr', {}, h('td', { class: 'small' }, fmtDate(d.t)), h('td', {}, d.stateName), h('td', { class: 'small' }, `${d.label || 'Phone'} · ${d.device}`))))))
      : h('p', { class: 'muted small' }, 'No downloads recorded yet (recorded since December 2026, while payments are on).'));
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

const TITLES = {
  dashboard: 'Dashboard', analytics: 'Analytics', tickets: 'Support tickets', license: 'Licenses', email: 'Email buyers', comp: 'Free codes',
  disaster: 'Disaster unlock', maps: 'Maps', settings: 'Settings', audit: 'Audit log', playbooks: 'Playbooks',
};

async function show(tab) {
  for (const b of document.querySelectorAll('#tabs button')) b.setAttribute('aria-selected', String(b.dataset.tab === tab));
  $('#banner').hidden = true;
  hideTip();
  $('#page-title').textContent = TITLES[tab] ?? '';
  document.title = `${TITLES[tab] ?? 'Admin'} · OffgridSure Admin`;
  $('#page-actions').replaceChildren();
  clearInterval(liveTimer);
  window.scrollTo(0, 0);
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
refreshTicketBadge();
// Back/forward or a pasted #tab link (e.g. from the new-ticket email) switch tabs too.
window.addEventListener('hashchange', () => {
  const tab = location.hash.slice(1);
  if (Object.hasOwn(views, tab) && $(`#tabs button[data-tab="${tab}"]`)?.getAttribute('aria-selected') !== 'true') show(tab);
});
const start = location.hash.slice(1);
show(Object.hasOwn(views, start) ? start : 'dashboard');
