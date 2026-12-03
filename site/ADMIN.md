# Owner admin (admin.offgridsure.com/admin_pro)

A small admin for running the business from a phone: sales, licenses, comp codes, disaster unlocks,
the payments switch, the maps catalog, an announcement banner and an audit log.

- Server: `site/admin.js` (`handleAdmin`, hooked in `site/worker.js` before static files).
- Page: `site/admin-ui/` (index.html, admin.js, admin.css). wrangler bundles these as text (the
  `rules` in `site/wrangler.jsonc`) and the Worker serves them **only after the login check**. They
  are never uploaded to the public R2 bucket.
- Data, all in the `offgridsure-site` R2 bucket under dot-folders the website never serves:
  - `.licenses/<CODE>.json`: the existing license records. Comp codes add `comp: true, note`.
  - `.admin/config.json`: `{ payments?: "on"|"off", disasterUnlock?: { "us-fl": "<ISO expiry>" }, disasterNotes?, announcement?: { en, fr, level, updatedAt } }`
  - `.admin/audit/<yyyy-mm>.jsonl`: one line per admin change (time, admin email, action, target, details).

Nothing about customers is collected. The only email stored is the admin's own, in the audit log.

## Security

0. **Its own host.** The admin lives on `admin.offgridsure.com` (`ADMIN_HOST`), which serves the admin
   and nothing else; `/` there redirects to `/admin_pro/`. The public site `offgridsure.com` answers 404
   for every admin path once `ADMIN_ON_MAIN` is `off`. While moving, `ADMIN_ON_MAIN: "on"` keeps the
   old `offgridsure.com/admin_pro` working too. `ADMIN_HOST` must be a `*.offgridsure.com` name, or it is ignored.
1. **Cloudflare Access** (Zero Trust) protects `admin.offgridsure.com/admin_pro*` (and, while moving,
   `offgridsure.com/admin_pro*`) in **one** Access application, so both share the same AUD tag. You log in with your email (one-time PIN).
2. The Worker **also verifies Access's JWT** (`Cf-Access-Jwt-Assertion`): RS256 signature against
   `https://<team>.cloudflareaccess.com/cdn-cgi/access/certs` (cached for an hour), `aud` = `ACCESS_AUD`,
   `iss`, `exp`/`nbf`, and the email must be in `ADMIN_EMAILS`. If any of `ACCESS_TEAM`, `ACCESS_AUD`,
   `ADMIN_EMAILS` is empty, `/admin_pro` answers 404 (fail closed). Paths that look like the admin
   (`//admin`, `/%61dmin`, `/admin.html`) go through the same check. The old `/admin` path always answers 404.
3. API (`/admin_pro/api/*`): JSON only. It requires `X-Admin: 1`, same-origin `Origin`/`Sec-Fetch-Site`,
   and `Content-Type: application/json` on POST. There is no CORS, input is validated strictly, bodies
   are limited to 8 KB, and every response is `no-store`.
4. Pages: CSP `script-src 'self'` with no inline code, `X-Frame-Options: DENY`, and `noindex`
   (meta tag and `X-Robots-Tag`). The admin is not in robots.txt or the sitemap.
5. Writes are limited to 20 per minute per admin, and all writes are audited. Stripe is called only
   from the server with `STRIPE_SECRET_KEY`. Error messages never include Stripe's error text or any secret.

## Setup (one time)

1. Cloudflare dashboard → **Zero Trust** → choose a team name (e.g. `offgridsure`), Free plan.
2. Settings → Authentication: keep **One-time PIN** (or add Google/GitHub).
3. Access → Applications → **Add application → Self-hosted**:
   - Domain `admin.offgridsure.com`, path empty (protects the whole admin host). Add a second
     destination `offgridsure.com`, path `admin_pro`, only while the old address is still open.
   - Session duration: 24 h or less.
   - Policy: Action **Allow**, Include → **Emails** → your email.
4. Copy the application's **Application Audience (AUD) Tag**.
5. In `site/wrangler.jsonc` set `ACCESS_TEAM` (team name), `ACCESS_AUD` (the AUD tag) and
   `ADMIN_EMAILS` (your email). These are not secrets. Then deploy (`scripts/deploy-site.sh`).
6. Open https://admin.offgridsure.com, log in, and check the Dashboard's setup list.

## Moving from offgridsure.com/admin_pro to admin.offgridsure.com

1. Deploy with `ADMIN_HOST: "admin.offgridsure.com"`, `ADMIN_ON_MAIN: "on"` and the
   `admin.offgridsure.com` custom domain in `routes` (wrangler creates its DNS record and certificate).
2. Cloudflare dashboard → **Zero Trust → Access → Applications** → the admin application → **Edit** →
   under **Public hostnames / Destinations**, **Add** `admin.offgridsure.com` (path empty) → **Save**.
   Keep the existing `offgridsure.com/admin_pro` entry for now. The AUD tag does not change.
3. Open https://admin.offgridsure.com, log in, and check that the dashboard loads.
4. Set `ADMIN_ON_MAIN` to `"off"` and deploy: `offgridsure.com/admin_pro` now answers 404.
5. Back in the Access application, remove the `offgridsure.com/admin_pro` entry.

Until step 2 is done the admin host answers 403 (no Access login, so no valid JWT): it fails closed.

## Tests

```
node site/test/api.test.mjs     # paid maps API (checkout, licenses, packs, config overrides, announcement)
node site/test/admin.test.mjs   # admin: Access JWT, CSRF, every feature, through worker.js
```
Every line must print `ok`. The tests use an in-memory R2, a mocked Stripe and a locally generated RSA key for Access.

## For the app (not wired up yet)

- `GET /api/announcement` → `{}` or `{ en, fr, level: "info"|"warning", updatedAt }`. Cached for 60 s
  and public (CORS `*`). The app can show it as a dismissible banner in the user's language and remember
  the `updatedAt` it dismissed.
- Disaster unlocks and the payments switch take effect at the server within about 60 s. Changing a
  license's plan or states takes effect for downloads at once. The phone's own copy of the license
  updates on its next restore.
