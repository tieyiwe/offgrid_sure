# Decisions log

Newest first. Each entry: decision, why, and the risk it carries.

## Phase 1 (prototype)

### D1. Routing engine: custom TypeScript A* on a preprocessed graph (recommended)

**Spike result.** Three options were evaluated against the SPEC targets: offline on iOS, Android and web, under 2 s for a
50 km route, a small bundle, and the ability to "mark road blocked".

| | A. Valhalla (native via Capacitor plugin) | B. GraphHopper (Android Java lib) | C. Custom TS A* in a Web Worker (built) |
|---|---|---|---|
| Platforms | iOS + Android via a native plugin; no maintained WASM/web build | Android only; no supported iOS or web build | iOS, Android and web, one codebase |
| App size added | ~15–25 MB of native libraries per platform (C++ core + deps) | ~10 MB+ of JARs, Android only | **~10 KB** of JS (inside the main bundle) |
| Data per region | Valhalla tile tree (similar size to our graph, plus admin/timezone DBs) | GH graph folder (CH/LM preparations add size) | `route.graph`, one flat binary file (sizes below) |
| Route quality | Excellent: turn restrictions, costing models, mature instructions | Excellent | Good: oneway, access, speeds, foot/car. **No turn restrictions yet** |
| Blocked roads | Supported (exclude locations/polygons) | Supported with custom models | Trivial (skip segment ids) and instant |
| Build effort | High: cross-compile C++ for iOS + Android, write a plugin bridge | High, and iOS still uncovered | Done in Phase 1, fully unit-tested |
| Who maintains it | Upstream project | Upstream project | Us |

**Measured (C, Maryland pack, Node 22 on the build container, single thread, `npm run bench`):**

| | Result |
|---|---|
| Graph | 817,971 nodes, 1,003,265 segments, 81 MB file |
| Load + spatial index | 0.84 s, ~18 MB extra heap (the graph buffer itself is mapped as typed arrays) |
| Drive, 40–60 km straight line (avg 71 km by road) | p50 83 ms, p95 187 ms, max 207 ms |
| Walk, 3–8 km | p50 2 ms, p95 13 ms |
| In the browser (e2e, Baltimore walk 1.6 mi) | 7–14 ms including snapping and instructions |

Even at 5–10x slower on a budget phone, a 50 km route stays well under the 2 s target. 4 of 44 random drive pairs had no
route (one-way dead ends in private/campus road islands). Islands are pruned per mode with undirected connectivity, and
directed pruning would remove the rest.

**Recommendation: C.** It is the only option that runs the same engine on iOS, Android and the web demo. It is a tiny
addition to the app and already beats the 2 s target with plenty of headroom for slower phones. Blocked roads are trivial.
What we give up is routing polish. These are known gaps to close in Phase 2:
1. Turn restrictions (OSM `restriction` relations): add to the pipeline as banned segment pairs.
2. Better instruction wording: roundabout exits, ramps, "keep left/right" at forks.
3. If longer routes are needed (cross-state), add an ALT or contraction-hierarchy pre-pass in the pipeline, still in TS.

If routing quality ever becomes the bottleneck, the engine sits behind `routing/routingClient.ts`, so Valhalla could
replace it on native without touching UI code.

### D2. Web search uses the official SQLite WASM build (`@sqlite.org/sqlite-wasm`), not sql.js

sql.js is compiled without FTS5. The official build has FTS5 and the OPFS "SAH pool" storage backend, so the search
database is read from device storage page by page instead of being loaded into RAM. That matters for phones with 2–3 GB
of RAM: the Maryland search DB is hundreds of MB. Native builds can switch to Capacitor SQLite behind the same worker API.

### D3. Packs are stored in OPFS and installed atomically

Each version is downloaded into its own folder (`/packs/<id>@<version>/`) and every file's SHA-256 is checked while it
streams. Only then does `active.json` switch to it and the old version get deleted. A failed or interrupted download
never touches the working pack (SPEC §5). Tiles are read straight from the OPFS file with `Blob.slice()`.

**Risk:** iOS WKWebView OPFS support is newer (iOS 15.2+ for OPFS, 16.4+ for `createWritable`, 17+ to be safe). On
native, Phase 2/3 should store packs with the Capacitor Filesystem plugin and pass file URLs or handles to the same code.
This needs testing on a real iPhone.

### D4. Map data source and clip

Geofabrik refuses connections from the build container, so the Maryland pack is clipped from the OSM France "US South"
extract (same OSM data, both mirrors update daily). Packs are clipped to the state boundary (OSM relation) plus a ~5 km
buffer. A plain bounding box pulled in D.C., Northern Virginia and Delaware and doubled the pack size.

Natural Earth (world-scale shapes for zooms 0–6) is replaced with an empty stand-in. A state pack doesn't need it and it
saves a 400 MB download per build.

### D5. Graph trimming

Sidewalks (`footway=sidewalk/crossing`), driveways, parking aisles, drive-throughs and emergency-access service roads are
left out of the routing graph. Roads stay walkable, so walking routes still work. This roughly halves the graph.

**Risk:** a destination at the end of a long private driveway snaps to the street instead.

### D5b. Pack size (Maryland, 2026-11-26 data)

| File | Size |
|---|---|
| `map.pmtiles` (z0–14, buildings from z13) | 154 MB |
| `search.sqlite` (1.47M addresses, 87k POIs, 136k street rows, 9k places) | 220 MB |
| `route.graph` | 81 MB |
| **Total download** | **~456 MB** |

The search DB is the biggest part, and Maryland's state-wide address import is why. Options for Phase 3, to decide
together:
- Store addresses as (street id, house number) instead of text: estimated −40%.
- Drop z14 building footprints: about −30% of the tiles.
- Delta-encode graph geometry: about −20% of the graph.

FTS5 prefix indexes were already removed (−71 MB; the worst query stays under 100 ms natively).

### D6. Map labels: bundled Inter glyphs (Latin only)

MapLibre needs SDF glyph files for labels. We generate them from Inter (`pipeline/build_glyphs.sh`) and bundle 7 Latin
ranges, 1.4 MB total, enough for English and French. Other scripts would need more ranges.

### D6b. App bundle (without packs)

- Production web build: 5.3 MB on disk (about 1.1 MB gzipped JS + wasm + CSS).
- Main pieces: MapLibre 1.4 MB (plus a 0.55 MB worker), SQLite wasm 0.88 MB, fonts and glyphs about 1.9 MB.
- The service worker precaches about 5 MB so the app shell boots with no network.

### D7. Units

English uses miles and feet (US market); French uses metric. A setting comes with the Me screen in Phase 2.

### D8. Things deliberately not in Phase 1

The SOS, help list, saved places, trail, airplane-mode test, native projects (`cap add ios/android`), voice guidance and
tier limits are all Phase 2+. The bottom nav shows the tabs (disabled) so the layout matches the design.
