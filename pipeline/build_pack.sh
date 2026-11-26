#!/usr/bin/env bash
# Build one OffgridSure region pack from an OSM extract.
#
#   ./build_pack.sh <region_id> "<Region Name>" <osm_boundary_relation_id> <source.osm.pbf> [out_root]
#
# Example (Maryland = OSM relation 162112, clipped from the OSM France "US South" extract):
#   ./build_pack.sh us-md "Maryland" 162112 ../packs/src/us-south-latest.osm.pbf
#
# The region is clipped to its official boundary plus a ~5 km buffer, so cross-border roads
# and nearby hospitals still work, without shipping the whole neighbouring state.
#
# Requires: java 21+, osmium-tool, python3 with pyosmium + shapely. Planetiler is fetched into .tools/.
# Output: <out_root>/<region_id>/{map.pmtiles, search.sqlite, route.graph, manifest.json}
set -euo pipefail

REGION_ID="$1"; REGION_NAME="$2"; RELATION="$3"; SOURCE="$4"
HERE="$(cd "$(dirname "$0")" && pwd)"
OUT_ROOT="${5:-$HERE/../packs}"
WORK="$HERE/.work/$REGION_ID"
OUT="$OUT_ROOT/$REGION_ID"
PLANETILER="$HERE/.tools/planetiler.jar"
mkdir -p "$WORK" "$OUT" "$HERE/.tools" "$HERE/.work/sources"

if [[ ! -f "$PLANETILER" ]]; then
  curl -sSL -o "$PLANETILER" https://github.com/onthegomap/planetiler/releases/latest/download/planetiler.jar
fi

echo "==> 1/5 Region boundary (relation $RELATION) -> buffered clip polygon"
# getid exits 1 when some members are outside the extract; region_polygon.py bridges those gaps.
osmium getid -r -O -o "$WORK/boundary.osm.pbf" "$SOURCE" "r$RELATION" || true
osmium export -O -o "$WORK/boundary.geojson" "$WORK/boundary.osm.pbf"
python3 "$HERE/region_polygon.py" "$WORK/boundary.geojson" "$WORK/clip.geojson"
BBOX="$(python3 -c "import json;from shapely.geometry import shape;b=shape(json.load(open('$WORK/clip.geojson'))['features'][0]['geometry']).bounds;print(','.join(f'{v:.4f}' for v in b))")"

echo "==> 2/5 Clip extract to polygon (bbox $BBOX)"
osmium extract --polygon "$WORK/clip.geojson" --strategy complete_ways --overwrite -o "$WORK/region.osm.pbf" "$SOURCE"

echo "==> 3/5 Vector tiles (Planetiler, lean OpenMapTiles schema)"
# Natural Earth only feeds world-scale zooms 0-6, which a state pack doesn't need. An empty
# stand-in avoids a 400 MB download.
NE="$HERE/.work/sources/natural_earth_empty.sqlite.zip"
if [[ ! -f "$NE" ]]; then
  python3 -c "import sqlite3,zipfile,os; p='$HERE/.work/ne.sqlite'; sqlite3.connect(p).execute('create table meta(x)'); zipfile.ZipFile('$NE','w').write(p,'natural_earth_vector.sqlite'); os.remove(p)"
fi
java -Xmx6g -jar "$PLANETILER" \
  --osm-path="$WORK/region.osm.pbf" \
  --output="$OUT/map.pmtiles" \
  --download --download-dir="$HERE/.work/sources" \
  --natural-earth-path="$NE" --download-osm-tile-weights=false \
  --bounds="$BBOX" \
  --maxzoom=14 \
  --exclude-layers=aeroway,aerodrome_label,mountain_peak,housenumber \
  --force

echo "==> 4/5 Routing graph + search database"
python3 "$HERE/osm_extract.py" "$WORK/region.osm.pbf" "$OUT"

echo "==> 5/5 Manifest"
python3 "$HERE/manifest.py" "$OUT" "$REGION_ID" "$REGION_NAME" "$BBOX"
ls -la "$OUT"
