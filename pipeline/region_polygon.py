#!/usr/bin/env python3
"""
Build a clip polygon for a region from its OSM boundary relation, plus a buffer so roads and
places just across the border stay routable. Output is GeoJSON for `osmium extract --polygon`.

Boundary relations in regional extracts often miss a few member ways (offshore parts), so the
member lines are chained greedily by nearest endpoint and the small gaps are bridged.

Usage: python3 region_polygon.py <boundary.geojson from osmium export> <out.geojson> [buffer_deg=0.05]
"""
import json
import math
import sys

from shapely.geometry import LineString, Polygon, mapping, shape
from shapely.ops import linemerge, unary_union


def chain(lines: list[list[tuple[float, float]]]) -> list[tuple[float, float]]:
    ring = list(lines.pop(0))
    while lines:
        end = ring[-1]
        best, best_d, flip = 0, math.inf, False
        for i, ln in enumerate(lines):
            for rev, pt in ((False, ln[0]), (True, ln[-1])):
                d = math.dist(end, pt)
                if d < best_d:
                    best, best_d, flip = i, d, rev
        nxt = lines.pop(best)
        ring.extend(reversed(nxt) if flip else nxt)
    return ring


def area_of(feats: list[dict]):
    """The region's area from `osmium export` features: the polygon if osmium could assemble it, else the chained lines."""
    polys = [shape(f["geometry"]) for f in feats if "Polygon" in f["geometry"]["type"]]
    if polys:
        return unary_union(polys)
    merged = linemerge(unary_union([shape(f["geometry"]) for f in feats if f["geometry"]["type"] == "LineString"]))
    parts = [list(g.coords) for g in getattr(merged, "geoms", [merged]) if isinstance(g, LineString)]
    return Polygon(chain(parts)).buffer(0)


def main() -> None:
    src, out = sys.argv[1], sys.argv[2]
    buffer_deg = float(sys.argv[3]) if len(sys.argv) > 3 else 0.05
    area = area_of(json.load(open(src))["features"])
    clip = area.buffer(buffer_deg).simplify(0.005)
    json.dump({"type": "FeatureCollection", "features": [{"type": "Feature", "properties": {}, "geometry": mapping(clip)}]},
              open(out, "w"))
    print(f"clip polygon: area {clip.area:.3f} deg², bounds {tuple(round(v, 4) for v in clip.bounds)}")


if __name__ == "__main__":
    main()
