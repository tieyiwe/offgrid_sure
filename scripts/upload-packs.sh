#!/usr/bin/env bash
# Upload built map packs to the Cloudflare R2 bucket that serves packs.offgridsure.com.
#
# Usage:  CLOUDFLARE_ACCOUNT_ID=<id> CLOUDFLARE_API_TOKEN=<token> scripts/upload-packs.sh [pack-id ...]
#         (no ids = every pack folder in ./packs that has a manifest.json)
#
# For each pack it uploads only the files the app downloads (the gzip copy when the manifest
# lists one, otherwise the original), then the manifest LAST, so a phone never sees a new
# manifest before the files it points to exist.
set -euo pipefail

BUCKET="${R2_BUCKET:-offgridsure-packs}"
PACKS_DIR="${PACKS_DIR:-packs}"
WRANGLER="${WRANGLER:-npx --yes wrangler@4}"

: "${CLOUDFLARE_ACCOUNT_ID:?Set CLOUDFLARE_ACCOUNT_ID (Cloudflare dashboard → Account home → Account ID)}"
: "${CLOUDFLARE_API_TOKEN:?Set CLOUDFLARE_API_TOKEN (an R2 edit token)}"

ids=("$@")
if [ ${#ids[@]} -eq 0 ]; then
  for m in "$PACKS_DIR"/*/manifest.json; do ids+=("$(basename "$(dirname "$m")")"); done
fi

put() { # put <local file> <object key> <content-type> <cache-control>
  echo "  ↑ $2 ($(du -h "$1" | cut -f1))"
  for attempt in 1 2 3 4; do
    if $WRANGLER r2 object put "$BUCKET/$2" --remote --file "$1" \
         --content-type "$3" --cache-control "$4" >/dev/null; then return 0; fi
    echo "    retry $attempt…"; sleep $((attempt * 5))
  done
  echo "  ✗ failed: $2" >&2; return 1
}

for id in "${ids[@]}"; do
  dir="$PACKS_DIR/$id"
  echo "Pack $id"
  # Files the app fetches: download.name when present, else name.
  python3 -c '
import json, sys
for f in json.load(open(sys.argv[1]))["files"]:
    served = f.get("download") or f
    for n in served.get("parts") or [served["name"]]: print(n)' "$dir/manifest.json" |
  while read -r name; do
    case "$name" in
      *.part[0-9][0-9][0-9]) type=application/octet-stream ;;
      *.gz) type=application/gzip ;;
      *.pmtiles) type=application/vnd.pmtiles ;;
      *) type=application/octet-stream ;;
    esac
    # Short cache: file names stay the same between map versions.
    put "$dir/$name" "$id/$name" "$type" "public, max-age=300"
  done
  put "$dir/manifest.json" "$id/manifest.json" application/json "no-cache"
done
echo "Done."
