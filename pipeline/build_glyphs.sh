#!/usr/bin/env bash
# Rebuild the map label glyphs bundled in app/public/glyphs (Latin ranges only, enough for EN + FR).
# MapLibre needs SDF glyph PBFs for labels; we bundle them so labels render with zero network.
#   requires: python3 + fonttools + brotli, node/npx
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; W="$HERE/.work/glyphs"; OUT="$HERE/../app/public/glyphs"
mkdir -p "$W/ttf" && cd "$W"
npm pack inter-ui@4.1.1 >/dev/null && mkdir -p inter && tar xzf inter-ui-4.1.1.tgz -C inter
for w in Regular Bold; do
  python3 -c "from fontTools.ttLib import TTFont; f=TTFont('inter/package/web/Inter-$w.woff2'); f.flavor=None; f.save('ttf/Inter-$w.ttf')"
done
npx -y @kartore/glyphore@0.2.0 build ttf -o out
for f in "Inter Regular" "Inter Bold"; do
  mkdir -p "$OUT/$f"
  for r in 0-255 256-511 512-767 768-1023 7680-7935 8192-8447 8448-8703; do
    [[ -f "out/$f/$r.pbf" ]] && cp "out/$f/$r.pbf" "$OUT/$f/"
  done
done
