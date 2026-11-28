# OffgridSure

**No signal. Still sure of the way home.** An emergency map that works with zero internet after install.
The full product spec is in [SPEC.md](SPEC.md); decisions and the routing spike are in [docs/decisions.md](docs/decisions.md).

```
/app        React + TypeScript + Vite PWA (Capacitor shell later): map, search, routing, all on-device
/server     Express server for Replit: landing page (/), web app (/app/), pack catalog
/pipeline   OSM extract -> region pack (tiles, routing graph, search DB, manifest)
/packs      locally built packs + source extracts (git-ignored)
/docs       decisions log
```

## Check your laptop

You need Node 20+ (for the app) and Java 21+, osmium-tool, and Python 3 with `osmium` + `shapely` (for building a pack).
Run each command. A version number means it's installed; "command not found" or an error means it isn't.

```bash
node -v
```

```bash
java -version
```

```bash
osmium --version
```

```bash
python3 --version
```

```bash
python3 -c "import osmium, shapely; print('pyosmium + shapely OK')"
```

Missing something? Install it:

| Tool | macOS (Homebrew) | Ubuntu / Debian |
|---|---|---|
| Node | `brew install node` | `sudo apt install nodejs npm` (or nodejs.org) |
| Java 21 | `brew install openjdk@21` | `sudo apt install openjdk-21-jre` |
| osmium-tool | `brew install osmium-tool` | `sudo apt install osmium-tool` |
| Python 3 | `brew install python` | `sudo apt install python3 python3-pip` |
| pyosmium + shapely | see the venv note below | `pip3 install osmium shapely` |

On macOS, Homebrew's Java needs linking and Homebrew's Python blocks global `pip install`. Run these from the repo root:

```bash
sudo ln -sfn "$(brew --prefix)/opt/openjdk@21/libexec/openjdk.jdk" /Library/Java/JavaVirtualMachines/openjdk-21.jdk
```

```bash
python3 -m venv .venv && source .venv/bin/activate && pip install osmium shapely
```

Run `source .venv/bin/activate` in each new terminal before building a pack.

On Windows, use WSL (Ubuntu) and follow the Ubuntu column. osmium-tool has no simple native Windows install.
The pack build also needs about 15 GB of free disk space (the source extract is 4.6 GB) and 8 GB of RAM.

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

Open http://localhost:5173 and tap **Download Maryland**.

**On your phone (same Wi-Fi):** phones only allow offline storage and GPS on `https://` pages, so use:

```bash
npm run dev:phone
```

Open the `https://` "Network" address it prints (e.g. `https://10.0.0.162:5173`). The certificate is self-signed, so
accept the warning once (Chrome: **Advanced → Proceed**; Safari: **Show Details → visit this website**).

**Install it on your phone like an app (real HTTPS, no warning):** serve the production build and open a free
Cloudflare quick tunnel to it (no account needed; install once with `brew install cloudflared`):

```bash
npm run serve
```

```bash
cloudflared tunnel --url http://localhost:4173
```

Open the `https://….trycloudflare.com` address it prints on your phone. Android Chrome: tap **Install app** (Packs
tab or home sheet). iPhone Safari: **Share → Add to Home Screen**. The app then opens full-screen from its own icon
and works offline. The tunnel address changes each time you start it; stop it with Ctrl+C.

**Test navigation without driving:** after a route is shown, tap **Simulate drive (test)** (dev builds, or add
`?simulate=1` to the URL). A fake GPS drives the route so you can watch the turn card, voice and camera. The dev server serves `packs/` at `/packs/` as a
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

## Landing page + server (Replit)

```bash
bash scripts/build-web.sh
```

```bash
PACKS_DIR=packs bash scripts/start-web.sh
```

Open http://localhost:3000 for the landing page and http://localhost:3000/app/ for the app. `PACKS_DIR` serves locally
built packs for demos only; in production packs come from a CDN (`PACKS_BASE_URL`, Phase 3).

On Replit, import the GitHub repo: `.replit` already builds and starts the server, and Replit provides HTTPS. Note that
packs are not hosted on Replit, so the app there can't download a map until the CDN is set up (Phase 3).

Landing-page screenshots are captured from the real app with the network off:

```bash
cd app && SCREENSHOTS=1 npm run e2e -- screens
```

Then convert the PNGs in `server/public/img/` to WebP.
