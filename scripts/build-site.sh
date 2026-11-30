#!/usr/bin/env bash
# Builds the static site Cloudflare serves at offgridsure.com into dist-site/:
#   /        landing + legal pages (server/public)
#   /app/    the installable web app, downloading maps from packs.offgridsure.com
# Security and cache headers mirror server/src/index.ts (see dist-site/_headers).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PACKS="${PACKS_BASE_URL:-https://packs.offgridsure.com}"
OUT="$ROOT/dist-site"

(cd "$ROOT/app" && npm ci --no-audit --no-fund && APP_BASE=/app/ VITE_PACKS_BASE_URL="$PACKS" npx vite build)

rm -rf "$OUT" && mkdir -p "$OUT"
cp -R "$ROOT/server/public/." "$OUT/"
cp -R "$ROOT/app/dist" "$OUT/app"

cat > "$OUT/_headers" <<HEADERS
/*
  X-Content-Type-Options: nosniff
  Referrer-Policy: no-referrer
  Permissions-Policy: interest-cohort=()
  Strict-Transport-Security: max-age=31536000
  Content-Security-Policy: default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; connect-src 'self' $PACKS; frame-ancestors 'none'

# The service worker, app shell and manifest must always be revalidated so updates reach phones.
/app/sw.js
  Cache-Control: no-cache
/app/
  Cache-Control: no-cache
/app/index.html
  Cache-Control: no-cache
/app/manifest.webmanifest
  Cache-Control: no-cache

# Hashed build files never change.
/app/assets/*
  Cache-Control: public, max-age=31536000, immutable
HEADERS

# The app's own 404 should load the app (it only ever uses /app/).
cp "$OUT/app/index.html" "$OUT/app/404.html"
echo "Built $(du -sh "$OUT" | cut -f1) into dist-site/"
