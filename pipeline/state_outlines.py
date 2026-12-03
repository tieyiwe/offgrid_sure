#!/usr/bin/env python3
"""
Build app/src/pack/stateOutlines.json: a simplified outline of every state, so the app can tell
exactly which state a point is in (pack boxes overlap a lot: Virginia's center lies inside
Maryland's box). Outlines come from the same OSM boundary relations the packs are clipped to.

Each state's outline is buffered like the pack clip (0.05°, ~5 km), so "inside" means "this pack has map here", simplified
to ~1 km and rounded to 3 decimals, which keeps all 51 to a small file.

Usage: python3 pipeline/state_outlines.py [extra list files...]
  Reads every pipeline/*.txt state list (id name relation source), plus MD (not in a list).
  States whose source extract is missing are kept from the existing JSON if present.
"""
import glob
import json
import os
import subprocess
import sys
import tempfile

from shapely.geometry import mapping, shape

sys.path.insert(0, os.path.dirname(__file__))
from region_polygon import area_of  # noqa: E402

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
OUT = os.path.join(ROOT, "app/src/pack/stateOutlines.json")
EXTRA = [("us-md", "162112", "packs/src/us-south-latest.osm.pbf"),
         ("us-ak", "1116270", "packs/src/alaska-latest.osm.pbf"),
         ("us-hi", "166563", "packs/src/hawaii-latest.osm.pbf")]


def states() -> dict[str, tuple[str, str]]:
    out: dict[str, tuple[str, str]] = {}
    for f in sorted(glob.glob(os.path.join(HERE, "*.txt"))) + sys.argv[1:]:
        for line in open(f):
            parts = line.split()
            if len(parts) >= 4 and parts[0].startswith("us-"):
                out[parts[0]] = (parts[-2], parts[-1])
    for sid, rel, src in EXTRA:
        out.setdefault(sid, (rel, src))
    return out


def round_coords(geom):
    def r(c):
        return [r(x) for x in c] if isinstance(c[0], (list, tuple)) else [round(c[0], 3), round(c[1], 3)]
    g = mapping(geom)
    return {"type": g["type"], "coordinates": r(g["coordinates"])}


def main() -> None:
    result = json.load(open(OUT)) if os.path.exists(OUT) else {}
    by_src: dict[str, dict[str, str]] = {}
    for sid, (rel, src) in states().items():
        by_src.setdefault(src, {})[sid] = rel
    with tempfile.TemporaryDirectory() as tmp:
        for src, rels in by_src.items():
            path = os.path.join(ROOT, src)
            if not os.path.exists(path):
                print(f"skip {src} (missing): {', '.join(sorted(rels))}")
                continue
            # One pass over the big extract pulls every boundary this source has.
            small = os.path.join(tmp, "b.osm.pbf")
            subprocess.run(["osmium", "getid", "-r", "-O", "-o", small, path, *[f"r{r}" for r in rels.values()]],
                           check=False, capture_output=True)
            for sid, rel in sorted(rels.items()):
                one, gj = os.path.join(tmp, "one.osm.pbf"), os.path.join(tmp, "one.geojson")
                subprocess.run(["osmium", "getid", "-r", "-O", "-o", one, small, f"r{rel}"], check=False, capture_output=True)
                subprocess.run(["osmium", "export", "-O", "-o", gj, one], check=True, capture_output=True)
                area = area_of(json.load(open(gj))["features"])
                outline = area.buffer(0.05).simplify(0.01)
                result[sid] = round_coords(outline)
                print(f"{sid}: {len(json.dumps(result[sid])) // 1024} KB")
    json.dump(dict(sorted(result.items())), open(OUT, "w"), separators=(",", ":"))
    print(f"wrote {OUT}: {len(result)} states, {os.path.getsize(OUT) // 1024} KB")


if __name__ == "__main__":
    main()
