#!/usr/bin/env bash
# Deploys offgridsure.com: builds dist-site/, uploads every file to the R2 bucket offgridsure-site
# (HTML and the service worker last, so new pages never point at missing files), then deploys the Worker.
# Needs CLOUDFLARE_API_TOKEN (Workers Scripts, R2, Workers Routes, DNS, Zone) and CLOUDFLARE_ACCOUNT_ID.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
ACC="${CLOUDFLARE_ACCOUNT_ID:-37083c10541c446b92925cca8d33dce5}"
BUCKET=offgridsure-site
API="https://api.cloudflare.com/client/v4/accounts/$ACC/r2/buckets"
AUTH="Authorization: Bearer ${CLOUDFLARE_API_TOKEN:?Set CLOUDFLARE_API_TOKEN}"

[[ "${SKIP_BUILD:-}" == 1 ]] || "$ROOT/scripts/build-site.sh"
curl -sf -X POST -H "$AUTH" -H 'Content-Type: application/json' -d "{\"name\":\"$BUCKET\"}" "$API" >/dev/null && echo "Created bucket $BUCKET" || true

cd "$ROOT/dist-site"
put() { # put <file>; the object key is the path, URL-encoded (font folders contain spaces)
  local key; key=$(python3 -c 'import sys,urllib.parse;print(urllib.parse.quote(sys.argv[1]))' "$1")
  for attempt in 1 2 3 4; do
    if curl -sf -X PUT -H "$AUTH" --data-binary "@$1" "$API/$BUCKET/objects/$key" >/dev/null; then return 0; fi
    sleep $((attempt * 3))
  done
  echo "failed: $1" >&2; return 1
}
LATE='\.html$|(^|/)sw\.js$|\.webmanifest$'
n=0
while IFS= read -r f; do put "$f"; n=$((n+1)); done < <(find . -type f ! -name _headers | sed 's|^\./||' | grep -vE "$LATE")
while IFS= read -r f; do put "$f"; n=$((n+1)); done < <(find . -type f ! -name _headers | sed 's|^\./||' | grep -E "$LATE")
echo "Uploaded $n files to $BUCKET"

cd "$ROOT" && npx --yes wrangler@4 deploy --config site/wrangler.jsonc
