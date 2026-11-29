#!/usr/bin/env bash
# Builds several state packs in sequence. Each line: <id> "<Name>" <OSM boundary relation> <source extract>
# Usage: pipeline/build_states.sh states.txt   (logs to pipeline/.build-<id>.log)
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
while read -r id name rel src; do
  [[ -z "$id" || "$id" == \#* ]] && continue
  name="${name//\"/}"; name="${name//_/ }"
  echo "==> $id ($name) from $src"
  if "$HERE/build_pack.sh" "$id" "$name" "$rel" "$src" > "$HERE/.build-$id.log" 2>&1; then
    echo "    ok: $(du -sh "$HERE/../packs/$id" | cut -f1)"
  else
    echo "    FAILED (see pipeline/.build-$id.log)"
  fi
done < "$1"
