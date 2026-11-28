#!/usr/bin/env bash
# Starts the OffgridSure server (landing page at /, app at /app/). Replit sets PORT.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
[[ -f "$ROOT/server/dist/index.js" && -f "$ROOT/app/dist/index.html" ]] || bash "$ROOT/scripts/build-web.sh"
exec node "$ROOT/server/dist/index.js"
