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

import numpy as np
import shapely
from shapely.geometry import LineString, Polygon, box, mapping, shape
from shapely.ops import linemerge, polygonize, unary_union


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


def crosses_180(feats: list[dict]) -> bool:
    """Whether the boundary has pieces on both sides of the 180° meridian (Alaska's Aleutians)."""
    xs = [x for f in feats for x, *_ in shapely.get_coordinates(shape(f["geometry"]))]
    return bool(xs) and min(xs) < -170 and max(xs) > 170


def area_across_180(feats: list[dict]):
    """
    A boundary ring that crosses 180° never closes in plain lon/lat, so osmium can't assemble it.
    Shift the eastern-hemisphere pieces by -360° (the ring then closes at -180), polygonize, and
    keep the part in normal range: a box around the whole globe would be useless. For Alaska this
    leaves out the uninhabited Near, Rat and Buldir islands west of 180°.
    """
    def west(g):
        return shapely.transform(g, lambda c: np.column_stack([np.where(c[:, 0] > 0, c[:, 0] - 360, c[:, 0]), c[:, 1]]))
    geoms = [west(shape(f["geometry"])) for f in feats]
    lines = [g for g in geoms if g.geom_type == "LineString"]
    polys = [g for g in geoms if "Polygon" in g.geom_type]
    area = unary_union([*polys, *polygonize(unary_union(lines))])
    return area.intersection(box(-180, -90, 0, 90))


def area_of(feats: list[dict]):
    """The region's area from `osmium export` features: the polygon if osmium could assemble it, else the chained lines."""
    if crosses_180(feats):
        return area_across_180(feats)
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
