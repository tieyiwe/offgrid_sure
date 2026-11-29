#!/usr/bin/env python3
"""
OffgridSure pack builder: OSM extract -> routing graph + search database.

One pass over a clipped .osm.pbf produces:
  route.graph   compact binary road graph (drive + walk), read by app/src/routing/graph.ts
  search.sqlite SQLite with an FTS5 index of addresses, streets, places and POIs

Usage: python3 osm_extract.py <input.osm.pbf> <out_dir>
"""
from __future__ import annotations

import math
import os
import re
import sqlite3
import struct
import sys
from array import array
from dataclasses import dataclass

import osmium

# ---------------------------------------------------------------------------
# Routing profile
# ---------------------------------------------------------------------------

MODE_CAR = 1
MODE_FOOT = 2

# Default car speeds (km/h) by highway class when no maxspeed is tagged.
CAR_SPEED = {
    "motorway": 100, "motorway_link": 60, "trunk": 85, "trunk_link": 50,
    "primary": 65, "primary_link": 45, "secondary": 55, "secondary_link": 40,
    "tertiary": 45, "tertiary_link": 35, "unclassified": 40, "residential": 35,
    "living_street": 15, "service": 20, "road": 30,
}
FOOT_ONLY = {"footway", "path", "pedestrian", "steps", "track", "cycleway", "bridleway", "corridor"}
NO_FOOT = {"motorway", "motorway_link", "trunk", "trunk_link"}
# Road class codes stored per segment (used for instruction wording and map debug).
ROAD_CLASS = {k: i for i, k in enumerate(
    ["other", "motorway", "trunk", "primary", "secondary", "tertiary", "unclassified",
     "residential", "service", "living_street", "footway", "path", "steps", "track", "cycleway",
     "pedestrian", "road"])}

DROP_SERVICE = {"driveway", "parking_aisle", "drive-through", "emergency_access"}
NO_VALUES = {"no", "private", "agricultural", "forestry", "delivery", "customers", "discouraged"}


def parse_maxspeed(value: str | None) -> float | None:
    """Return km/h from an OSM maxspeed tag, or None. US values are usually mph."""
    if not value:
        return None
    m = re.match(r"^\s*(\d+(?:\.\d+)?)\s*(mph|km/h|kmh)?", value)
    if not m:
        return None
    speed = float(m.group(1))
    return speed * 1.609 if m.group(2) == "mph" else speed


def way_modes(tags: osmium.osm.TagList) -> int:
    """Bitmask of travel modes allowed on a way."""
    hw = tags.get("highway")
    if hw is None or tags.get("area") == "yes":
        return 0
    # Sidewalks/crossings duplicate the road beside them (roads stay walkable), and driveways
    # and parking aisles are dead ends: dropping them roughly halves the graph.
    if hw == "footway" and tags.get("footway") in ("sidewalk", "crossing", "traffic_island"):
        return 0
    if hw == "service" and tags.get("service") in DROP_SERVICE:
        return 0
    access = tags.get("access")
    modes = 0
    if hw in CAR_SPEED:
        car_tag = tags.get("motor_vehicle") or tags.get("motorcar") or access
        if car_tag not in NO_VALUES:
            modes |= MODE_CAR
    if (hw in CAR_SPEED and hw not in NO_FOOT) or hw in FOOT_ONLY:
        foot_tag = tags.get("foot") or access
        if foot_tag not in NO_VALUES or tags.get("foot") in ("yes", "designated", "permissive"):
            modes |= MODE_FOOT
    elif hw in NO_FOOT and tags.get("foot") in ("yes", "designated"):
        modes |= MODE_FOOT
    return modes


def oneway_dir(tags: osmium.osm.TagList) -> int:
    """+1 forward only, -1 backward only, 0 both directions (for cars)."""
    ow = tags.get("oneway")
    if ow in ("yes", "1", "true"):
        return 1
    if ow == "-1":
        return -1
    if ow == "no":
        return 0
    if tags.get("junction") in ("roundabout", "circular") or tags.get("highway") in ("motorway", "motorway_link"):
        return 1
    return 0


# ---------------------------------------------------------------------------
# Search / POI categories
# ---------------------------------------------------------------------------

def emergency_category(tags: osmium.osm.TagList) -> str | None:
    """Map OSM tags to the app's help categories (section 5 of SPEC)."""
    a = tags.get("amenity")
    if a == "hospital" or tags.get("healthcare") == "hospital":
        return "hospital"
    if a in ("clinic", "doctors") or tags.get("healthcare") in ("clinic", "urgent_care"):
        return "clinic"
    if a == "pharmacy" or tags.get("healthcare") == "pharmacy":
        return "pharmacy"
    if (tags.get("social_facility") == "shelter" or tags.get("emergency") == "assembly_point"
            or (a == "shelter" and tags.get("shelter_type") in ("emergency", "evacuation"))):
        return "shelter"
    if a in ("drinking_water", "water_point") or tags.get("drinking_water") == "yes" and a == "fountain":
        return "water"
    if a == "fuel":
        return "fuel"
    if a == "charging_station" and tags.get("motorcar") != "no":
        return "charging"
    if a == "police":
        return "police"
    if a == "fire_station":
        return "fire"
    return None


# OSM socket:* keys -> the plug names drivers know.
SOCKETS = {
    "socket:type1_combo": "CCS", "socket:type2_combo": "CCS", "socket:nacs": "NACS (Tesla)",
    "socket:tesla_supercharger": "NACS (Tesla)", "socket:tesla_destination": "NACS (Tesla)",
    "socket:chademo": "CHAdeMO", "socket:type1": "J1772", "socket:type2": "Type 2",
}


def poi_name(tags: osmium.osm.TagList, cat: str) -> str:
    """Proper display name; unnamed charging stations use their network/brand/operator."""
    name = tags.get("name") or ""
    if name:
        return name
    if cat == "charging":
        return tags.get("brand") or tags.get("network") or tags.get("operator") or "EV charging"
    return tags.get("brand") or tags.get("operator") or cat.title()


def poi_details(tags: osmium.osm.TagList, cat: str) -> str:
    """Extra searchable/displayed facts: for EV charging the network, charger count and plugs."""
    if cat != "charging":
        return ""
    parts = ["EV charging"]
    network = tags.get("network") or tags.get("brand") or tags.get("operator")
    if network and network != tags.get("name"):
        parts.append(network)
    cap = tags.get("capacity")
    if cap and cap.isdigit():
        parts.append(f"{cap} chargers" if cap != "1" else "1 charger")
    plugs = []
    for key, label in SOCKETS.items():
        v = tags.get(key)
        if v and v != "no" and label not in plugs:
            plugs.append(label)
    if plugs:
        parts.append(", ".join(plugs))
    if tags.get("fee") == "no":
        parts.append("free")
    return " · ".join(parts)


SEARCHABLE_KEYS = ("amenity", "shop", "tourism", "leisure", "office", "healthcare", "craft", "public_transport")
PLACE_TYPES = {"city", "town", "village", "hamlet", "suburb", "neighbourhood", "locality", "quarter"}


def address_of(tags: osmium.osm.TagList) -> tuple[str, str]:
    """Return (street address, city) from addr:* tags."""
    num = tags.get("addr:housenumber", "")
    street = tags.get("addr:street", "")
    addr = f"{num} {street}".strip()
    city = tags.get("addr:city", "")
    return addr, city


def phone_of(tags: osmium.osm.TagList) -> str:
    """First phone number of a POI (OSM allows several, separated by ';')."""
    raw = tags.get("phone") or tags.get("contact:phone") or tags.get("emergency:phone") or ""
    return raw.split(";")[0].strip()


@dataclass
class RoadWay:
    refs: array          # OSM node ids
    lats: array          # degrees
    lons: array
    modes: int
    oneway: int
    speed: float         # car speed km/h
    rclass: int
    name: str


class Collector(osmium.SimpleHandler):
    """Collects routable ways and searchable features in a single pass."""

    def __init__(self) -> None:
        super().__init__()
        self.roads: list[RoadWay] = []
        self.node_use: dict[int, int] = {}
        # rows: (kind, category, name, address, city, lat, lon, phone)
        self.rows: list[tuple] = []

    # -- helpers ----------------------------------------------------------
    def _feature(self, tags, lat: float, lon: float) -> None:
        name = tags.get("name", "")
        cat = emergency_category(tags)
        addr, city = address_of(tags)
        place = tags.get("place")
        if place in PLACE_TYPES and name:
            self.rows.append(("place", place, name, "", tags.get("is_in", ""), lat, lon, "", ""))
            return
        if cat:
            self.rows.append(("poi", cat, poi_name(tags, cat), addr, city, lat, lon, phone_of(tags), poi_details(tags, cat)))
            return
        if name and any(k in tags for k in SEARCHABLE_KEYS):
            kind_tag = next(tags.get(k) for k in SEARCHABLE_KEYS if k in tags)
            self.rows.append(("poi", kind_tag, name, addr, city, lat, lon, phone_of(tags), ""))
            return
        if tags.get("addr:housenumber") and tags.get("addr:street"):
            self.rows.append(("address", "", "", addr, city, lat, lon, "", ""))

    # -- osmium callbacks -------------------------------------------------
    def node(self, n) -> None:
        if len(n.tags) and n.location.valid():
            self._feature(n.tags, n.location.lat, n.location.lon)

    def way(self, w) -> None:
        tags = w.tags
        modes = way_modes(tags)
        if modes:
            lats, lons, refs = array("d"), array("d"), array("q")
            for nd in w.nodes:
                if not nd.location.valid():
                    return
                refs.append(nd.ref)
                lats.append(nd.location.lat)
                lons.append(nd.location.lon)
            if len(refs) < 2:
                return
            hw = tags.get("highway")
            speed = parse_maxspeed(tags.get("maxspeed")) or CAR_SPEED.get(hw, 30)
            name = tags.get("name") or tags.get("ref") or ""
            self.roads.append(RoadWay(refs, lats, lons, modes, oneway_dir(tags), speed,
                                      ROAD_CLASS.get(hw.replace("_link", ""), 0), name))
            for i, ref in enumerate(refs):
                # Endpoints always count as junctions; interior nodes count once per way.
                self.node_use[ref] = self.node_use.get(ref, 0) + (2 if i in (0, len(refs) - 1) else 1)
            return
        # Buildings / areas with POI or address tags: use the centroid of the outline.
        if len(tags) and ("building" in tags or any(k in tags for k in SEARCHABLE_KEYS)
                          or "addr:housenumber" in tags):
            try:
                pts = [(nd.location.lat, nd.location.lon) for nd in w.nodes if nd.location.valid()]
            except osmium.InvalidLocationError:
                return
            if pts:
                self._feature(tags, sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts))


# ---------------------------------------------------------------------------
# Graph building
# ---------------------------------------------------------------------------

def haversine(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371008.8
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = p2 - p1, math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


MIN_COMPONENT_NODES = 100


def prune_islands(n_nodes: int, seg_u: array, seg_v: array, seg_flags: array) -> dict:
    """Clear a mode's flags on small road islands (private estates, isolated paths, data gaps).

    Without this, a GPS fix can snap to a road that connects to nothing and every route fails.
    Per mode, any connected component (undirected) with fewer than MIN_COMPONENT_NODES nodes is
    removed, except the largest one (so tiny test regions keep their network).
    """
    removed = {}
    for mode, mask in (("car", 3), ("foot", 4)):
        parent = list(range(n_nodes))

        def find(x: int) -> int:
            while parent[x] != x:
                parent[x] = parent[parent[x]]
                x = parent[x]
            return x

        segs = [s for s in range(len(seg_u)) if seg_flags[s] & mask]
        for s in segs:
            a, b = find(seg_u[s]), find(seg_v[s])
            if a != b:
                parent[a] = b
        size: dict[int, int] = {}
        for s in segs:
            for n in (seg_u[s], seg_v[s]):
                size[find(n)] = size.get(find(n), 0) + 1  # counts node-incidences; fine as a size proxy
        if not size:
            continue
        largest = max(size, key=size.get)
        count = 0
        for s in segs:
            root = find(seg_u[s])
            if root != largest and size[root] < 2 * MIN_COMPONENT_NODES:
                seg_flags[s] &= ~mask & 0xFF
                count += 1
        removed[mode] = count
    return removed


def build_graph(c: Collector, out_path: str) -> dict:
    """Split ways into junction-to-junction segments and write the binary graph.

    Binary layout (little endian), version 1 -- keep in sync with app/src/routing/graph.ts:
      header: magic 'OGSG', u32 version, u32 nodes N, u32 segments S, u32 edges E,
              u32 geomPoints G, u32 names K, u32 nameBytes B
      i32[N] nodeLat (1e-6 deg), i32[N] nodeLon
      u32[N+1] firstEdge (CSR)
      u32[E] edgeTarget, u32[E] edgeSeg (bit 31 = traversed against segment direction)
      u32[S] segU, u32[S] segV, f32[S] segLength (m), u8[S] segSpeed (km/h),
      u8[S] segFlags (bit0 car fwd, bit1 car bwd, bit2 foot), u8[S] segClass, pad to 4,
      u32[S] segName, u32[S+1] segGeomStart, i32[G] geomLat, i32[G] geomLon (interior points)
      u32[K+1] nameOffset, u8[B] utf8 names
    """
    node_index: dict[int, int] = {}
    node_lat, node_lon = array("i"), array("i")

    def node_id(ref: int, lat: float, lon: float) -> int:
        idx = node_index.get(ref)
        if idx is None:
            idx = len(node_lat)
            node_index[ref] = idx
            node_lat.append(round(lat * 1e6))
            node_lon.append(round(lon * 1e6))
        return idx

    names: dict[str, int] = {"": 0}
    seg_u, seg_v, seg_len = array("I"), array("I"), array("f")
    seg_speed, seg_flags, seg_class = array("B"), array("B"), array("B")
    seg_name, seg_geom_start = array("I"), array("I", [0])
    geom_lat, geom_lon = array("i"), array("i")

    for road in c.roads:
        name_idx = names.setdefault(road.name, len(names))
        flags = 0
        if road.modes & MODE_CAR:
            flags |= (1 if road.oneway >= 0 else 0) | (2 if road.oneway <= 0 else 0)
        if road.modes & MODE_FOOT:
            flags |= 4
        start = 0
        n = len(road.refs)
        for i in range(1, n):
            if i != n - 1 and c.node_use.get(road.refs[i], 0) < 2:
                continue
            length = sum(haversine(road.lats[j], road.lons[j], road.lats[j + 1], road.lons[j + 1])
                         for j in range(start, i))
            seg_u.append(node_id(road.refs[start], road.lats[start], road.lons[start]))
            seg_v.append(node_id(road.refs[i], road.lats[i], road.lons[i]))
            seg_len.append(length)
            seg_speed.append(max(5, min(130, round(road.speed))))  # router heuristic assumes <= 130
            seg_flags.append(flags)
            seg_class.append(road.rclass)
            seg_name.append(name_idx)
            for j in range(start + 1, i):
                geom_lat.append(round(road.lats[j] * 1e6))
                geom_lon.append(round(road.lons[j] * 1e6))
            seg_geom_start.append(len(geom_lat))
            start = i

    n_nodes, n_segs = len(node_lat), len(seg_u)
    pruned = prune_islands(n_nodes, seg_u, seg_v, seg_flags)
    # Directed edges (CSR). Car and foot share edges; flags decide which mode may use them.
    out_edges: list[list[int]] = [[] for _ in range(n_nodes)]
    for s in range(n_segs):
        f = seg_flags[s]
        if f & 1 or f & 4:
            out_edges[seg_u[s]].append(s)
        if f & 2 or f & 4:
            out_edges[seg_v[s]].append(s | 0x80000000)
    first_edge, edge_target, edge_seg = array("I", [0]), array("I"), array("I")
    for u in range(n_nodes):
        for e in out_edges[u]:
            s = e & 0x7FFFFFFF
            edge_target.append(seg_u[s] if e & 0x80000000 else seg_v[s])
            edge_seg.append(e)
        first_edge.append(len(edge_target))

    name_list = sorted(names, key=names.get)
    name_bytes = bytearray()
    name_off = array("I", [0])
    for nm in name_list:
        name_bytes += nm.encode("utf-8")
        name_off.append(len(name_bytes))

    with open(out_path, "wb") as f:
        f.write(b"OGSG")
        f.write(struct.pack("<7I", 1, n_nodes, n_segs, len(edge_target), len(geom_lat),
                            len(name_list), len(name_bytes)))
        for arr in (node_lat, node_lon, first_edge, edge_target, edge_seg, seg_u, seg_v, seg_len):
            arr.tofile(f)
        for arr in (seg_speed, seg_flags, seg_class):
            arr.tofile(f)
        f.write(b"\0" * ((4 - (3 * n_segs) % 4) % 4))
        for arr in (seg_name, seg_geom_start, geom_lat, geom_lon, name_off):
            arr.tofile(f)
        f.write(name_bytes)
        f.write(b"\0" * ((4 - len(name_bytes) % 4) % 4))
    return {"nodes": n_nodes, "segments": n_segs, "edges": len(edge_target), "geomPoints": len(geom_lat),
            "islandSegmentsRemoved": pruned}


# ---------------------------------------------------------------------------
# Search database
# ---------------------------------------------------------------------------

def build_search(c: Collector, out_path: str) -> dict:
    """Write features + street names into SQLite with an FTS5 index."""
    if os.path.exists(out_path):
        os.remove(out_path)
    db = sqlite3.connect(out_path)
    db.executescript("""
        PRAGMA page_size = 4096;
        CREATE TABLE feature (
          id INTEGER PRIMARY KEY,
          kind TEXT NOT NULL,      -- poi | address | street | place
          category TEXT NOT NULL,  -- hospital, pharmacy, fuel, ... or OSM value
          name TEXT NOT NULL,
          address TEXT NOT NULL,
          city TEXT NOT NULL,
          lat REAL NOT NULL,
          lon REAL NOT NULL,
          phone TEXT NOT NULL DEFAULT '',  -- for "Call" in the Help list (POIs only)
          details TEXT NOT NULL DEFAULT '' -- e.g. EV charging network, chargers, plugs
        );
        CREATE INDEX feature_category ON feature(category, lat, lon);
        CREATE VIRTUAL TABLE feature_fts USING fts5(
          name, address, city, details, content='feature', content_rowid='id',
          tokenize='unicode61 remove_diacritics 2'
          -- no prefix indexes: saves ~25% of the DB; prefix queries stay < 100 ms
        );
    """)
    rows = list(c.rows)
    # One "street" row per (name, ~1 km cell) so long roads are findable near each town.
    seen: set[tuple[str, int, int]] = set()
    for road in c.roads:
        if not road.name or not road.modes & MODE_CAR:
            continue
        mid = len(road.lats) // 2
        lat, lon = road.lats[mid], road.lons[mid]
        key = (road.name, int(lat * 100), int(lon * 100))
        if key not in seen:
            seen.add(key)
            rows.append(("street", "street", road.name, "", "", lat, lon, "", ""))
    db.executemany("INSERT INTO feature(kind, category, name, address, city, lat, lon, phone, details) VALUES (?,?,?,?,?,?,?,?,?)",
                   rows)
    db.execute("INSERT INTO feature_fts(feature_fts) VALUES ('rebuild')")
    db.execute("INSERT INTO feature_fts(feature_fts) VALUES ('optimize')")
    db.commit()
    stats = dict(db.execute("SELECT kind, count(*) FROM feature GROUP BY kind").fetchall())
    db.execute("VACUUM")
    db.close()
    return stats


def main() -> None:
    src, out_dir = sys.argv[1], sys.argv[2]
    os.makedirs(out_dir, exist_ok=True)
    c = Collector()
    c.apply_file(src, locations=True, idx="flex_mem")
    print(f"ways: {len(c.roads)} routable, features: {len(c.rows)}", flush=True)
    print("graph:", build_graph(c, os.path.join(out_dir, "route.graph")), flush=True)
    print("search:", build_search(c, os.path.join(out_dir, "search.sqlite")), flush=True)


if __name__ == "__main__":
    main()
