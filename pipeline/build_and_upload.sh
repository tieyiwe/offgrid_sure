#!/usr/bin/env bash
# Build each listed state, upload it to R2, then free local disk (keeps only manifest.json).
# Usage: CLOUDFLARE_ACCOUNT_ID=... CLOUDFLARE_API_TOKEN=... pipeline/build_and_upload.sh <states.txt>
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; ROOT="$HERE/.."
cd "$ROOT"
while read -r id name rel src; do
  [[ -z "$id" || "$id" == \#* ]] && continue
  if [[ -f "packs/$id/.uploaded" ]]; then echo "skip $id (already uploaded)"; continue; fi
  name="${name//_/ }"; start=$(date +%s)
  echo "==> $id ($name)"
  if ! "$HERE/build_pack.sh" "$id" "$name" "$rel" "$src" > "$HERE/.build-$id.log" 2>&1; then
    echo "    BUILD FAILED (pipeline/.build-$id.log)"; continue
  fi
  if ! scripts/upload-packs.sh "$id" > "$HERE/.upload-$id.log" 2>&1; then
    echo "    UPLOAD FAILED (pipeline/.upload-$id.log)"; continue
  fi
  dl=$(python3 -c 'import json,sys;print(round(sum((f.get("download") or f)["size"] for f in json.load(open(sys.argv[1]))["files"])/1e6))' "packs/$id/manifest.json")
  find "packs/$id" -type f ! -name manifest.json -delete; rm -rf "$HERE/.work/$id"; touch "packs/$id/.uploaded"
  echo "    ok: ${dl} MB download, $(( ($(date +%s)-start)/60 )) min"
done < "$1"
