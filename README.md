# OffgridSure

**No signal. Still sure of the way home.** An emergency map that works with zero internet after install.
The full product spec is in [SPEC.md](SPEC.md); decisions and the routing spike are in [docs/decisions.md](docs/decisions.md).

```
/app        React + TypeScript + Vite PWA (Capacitor shell later): map, search, routing, all on-device
/pipeline   OSM extract -> region pack (tiles, routing graph, search DB, manifest)
/packs      locally built packs + source extracts (git-ignored)
/docs       decisions log
```

## Build a pack (Maryland)

Needs Java 21+, `osmium-tool`, Python 3 with `osmium` (pyosmium) and `shapely`.

```bash
mkdir -p packs/src && curl -L -o packs/src/us-south-latest.osm.pbf https://download.openstreetmap.fr/extracts/north-america/us-south-latest.osm.pbf
```

```bash
pipeline/build_pack.sh us-md "Maryland" 162112 packs/src/us-south-latest.osm.pbf
```

Output: `packs/us-md/{map.pmtiles, route.graph, search.sqlite, manifest.json}`. Any extract that contains the
state works (Geofabrik's `maryland-latest.osm.pbf` is smaller and faster when reachable). `162112` is the OSM
relation id of Maryland's boundary.

## Run the app

```bash
cd app && npm install
```

```bash
npm run dev
```

Open http://localhost:5173 and tap **Download Maryland**. The dev server serves `packs/` at `/packs/` as a
stand-in for the CDN. After the download the app needs no network at all.

## Tests

```bash
npm test
```

Unit tests (routing + search). They run the real Python pipeline on a small OSM fixture, so they also check
the binary graph format end to end.

```bash
npm run e2e
```

Offline end-to-end test: builds the PWA, installs the pack, switches the browser offline, reloads, searches
and routes, and fails if any request reaches the network. Saves layout screenshots to
`app/test-results/layouts/`.

```bash
npm run bench
```

Routing benchmark on the real Maryland graph.

Map data © OpenStreetMap contributors (ODbL).
