#!/usr/bin/env bash
# Builds everything the Replit server hosts: the web app under /app/ and the server itself.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
(cd "$ROOT/app" && npm ci && APP_BASE=/app/ npx vite build)
(cd "$ROOT/server" && npm ci && npm run build)
