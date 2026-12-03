# Master Prompt: Offline Emergency Map App

> Paste everything below into Claude Code at the start of the project. Also save it in the repo root as `SPEC.md` so Claude Code can come back to it in every session.
> App name: **OffgridSure**. Domain: offgridsure.com. Slogan: "No signal. Still sure of the way home." (FR: "Sans réseau, toujours sûr du chemin.") Use the name in the app header, store listing, landing page and SMS text.

---

## 0. Your role and how we work

You are the lead engineer on a paid, offline-first emergency map app. Build it in phases. After each phase:
1. Stop and show me what works, how to run it, and what is left.
2. List any decisions you made and any risks you found.
3. Wait for my "go" before starting the next phase.

Rules:
- Ask me before adding any paid service, changing the tech stack, or deleting files.
- Write clean, typed, commented code. Small components. No dead code.
- Commit after each working step with a clear message.
- Never use Google Maps data or APIs. Map data comes only from OpenStreetMap (OSM), and the app must show "© OpenStreetMap contributors" attribution.
- Never collect user data. No analytics that send personal or location data. Everything personal stays on the device.
  - Owner-approved exception (2026-12): the email a buyer enters at Stripe checkout is used for the receipt, restoring the purchase and purchase-related messages; news emails only to buyers who tick the unticked opt-in box, each with one-tap unsubscribe. The email stays in Stripe (no copy kept by us); unsubscribes are stored as a keyed hash.
  - Owner-approved exception (2026-12): anonymous server-side counts for the admin (site/stats.js): visits, page views, app loads, map downloads (state + plan), checkouts, restores, support requests, each with country + state/province, device type and OS family. No IP, cookie, device id, city or coordinates; the app sends nothing. Paid licenses keep their last 50 downloads (time, state, phone id). Support requests (email, issue, message, app version, installed maps, restore code) are kept until closed, deleted within 12 months.

---

## 1. The product in one paragraph

An emergency map that works with **zero internet** after install. People use it during disasters, blackouts and network outages to find help (hospitals, shelters, water, pharmacies, fuel), get home or to family by saved routes, retrace their path, and send an SOS text with their GPS location. Users download regional map packs once and update them when they're back online. It's sold as a paid download with two tiers.

### Supported devices (decided)
**Phones and tablets only, iOS and Android.** Desktop is out of scope for now (no GPS, no SMS, and laptops aren't carried in emergencies). Don't build desktop layouts or desktop installers. The Replit web build is only for demos and doesn't need to be polished on desktop.

| Device | Layout |
|---|---|
| Phone (portrait, under 600 px wide) | Single column: full-screen map + bottom sheet + bottom nav (the approved design) |
| Phone landscape | Map full screen; bottom sheet becomes a left side panel (max 360 px); bottom nav moves into the panel |
| Tablet (600 px wide and up, portrait or landscape) | **Split view**: side panel on the left (360 to 420 px) with search, help list, saved places, route steps; map fills the rest. Nav rail (icons + labels) on the far left instead of the bottom nav. SOS and Get me home stay pinned at the top of the panel. |
| Large tablet landscape (1024 px+) | Same split view; panel can widen to 420 px; nav instruction card floats over the map, top center |

Layout rules:
- One codebase, responsive by breakpoints (600 px, 1024 px). No separate tablet app.
- Every screen in section 7 must work in all four layouts. Test each phase on: a small phone (360×640), a large phone (430×932), a 10" tablet (800×1280) and a 12.9" tablet in landscape (1366×1024).
- Support rotation without losing state (active route, search, SOS hold).
- Honor safe areas (notches, home indicators) and split-screen/multitasking on iPad and Android tablets.
- Tablets without a cell radio (Wi-Fi-only): hide the SMS-based SOS send button and show "SOS text needs a phone with a SIM. Your emergency card and location are below." GPS may also be missing on Wi-Fi-only tablets: detect it and explain clearly.

---

## 2. Tech stack

| Layer | Choice |
|---|---|
| App | React + TypeScript + Vite |
| Native wrapper | Capacitor (iOS + Android) for real offline storage, SMS, GPS, compass, flashlight |
| Web build | PWA (service worker, installable), hosted on Replit for demos and the landing page |
| Map rendering | MapLibre GL JS with vector tiles from local `.pmtiles` files |
| Offline routing | Engine runs on the device. **Phase 1 spike:** evaluate options (e.g. a WebAssembly routing engine, a native routing library via a Capacitor plugin, or a lightweight custom router on a preprocessed graph). Report pros, cons and package sizes, then recommend one before building on it. |
| Offline search | SQLite with full-text search (Capacitor SQLite on native, sql.js/OPFS on web) |
| Local data | SQLite for saved places, trail, contacts, settings |
| State | Zustand (or similar, light) |
| Styling | Tailwind CSS with the design tokens in section 7 |
| i18n | English + French from day one (react-i18next). No hardcoded strings. |
| Backend (Replit) | Node + Express (or Fastify): landing page, Stripe checkout, license key issue/verify, pack catalog JSON |
| Pack files | Object storage + CDN (e.g. Cloudflare R2). **Not** served from Replit. |
| Data pipeline | Scripts that turn an OSM region extract into packs (section 5) |

---

## 3. Architecture

```
[OSM extract] -> [pipeline scripts] -> region pack files -> [CDN storage]
                                                  ^
[Replit server] -- catalog.json, license, Stripe -+
        |
        v
[App on phone]  downloads packs once -> stores locally -> runs 100% offline
```

On the device, everything runs locally: map, search, routing, places, GPS, compass, SOS. The app only goes online to buy, verify the license, and download or update packs.

---

## 4. Core features (by phase)

### Phase 1: Prototype (prove the hard part)
- One region pack (Maryland) loaded from a local file
- Offline map: pan, zoom, rotate, my location dot
- Offline address and place search
- Offline turn-by-turn routing, drive and walk
- Routing engine spike and recommendation (see section 2)
- Proof test: works with network fully disabled

### Phase 2: MVP
- **Nearest help**: list sorted by distance with category chips (Hospital, Shelter, Pharmacy, Water, Fuel, Police, Fire). Tap to route or call.
- **Get me home**: one tap from the home screen
- **Saved places** with "route always ready" (section 6)
- **SOS**: hold 3 seconds, then send an SMS with GPS coordinates to up to 3 contacts. Uses the native SMS composer (Capacitor). Works without data.
- **Emergency card**: name, blood type, allergies, meeting point. Viewable without unlocking the app's other screens.
- **Breadcrumb trail**: records the path walked/driven; "Backtrack" routes back along it
- **Mark road blocked**: long-press a road and the router avoids it
- **Compass** screen with bearing to a selected destination (fallback when routing fails)
- **Battery saver**: dark UI by default, reduced GPS polling, dim between turns
- **First-launch airplane mode test** (section 6)
- Tools: flashlight, loud alarm, offline first-aid guide (short cards)

### Phase 3: Launch
- Pack manager: download, update (delta when possible), delete, storage meter
- Pack catalog from the Replit server, packs from the CDN
- Stripe checkout + license key on Replit; app verifies once online, then works offline
- Tiers and limits (section 6)
- App store builds via Capacitor, listed for iPhone + iPad and Android phones + tablets (with tablet screenshots)
- Landing page on Replit
- 3 to 5 regions live

### Phase 4: Grow (do not build yet)
- Phone-to-phone sharing of hazard pins and messages over Bluetooth / Wi-Fi Direct
- Family sharing of saved places
- Official shelter and evacuation data where governments publish it
- B2B white-label version

---

## 5. Data pipeline (scripts in `/pipeline`)

For each region:
1. Download the OSM extract (`.osm.pbf`, e.g. from Geofabrik)
2. Build vector tiles into one `.pmtiles` file (e.g. Planetiler), with a lean schema: roads, buildings, water, landuse, places, POIs
3. Build the routing graph for drive + walk in the format the chosen engine needs
4. Extract emergency POIs (hospital, clinic, pharmacy, shelter, drinking_water, fuel, police, fire_station) and addresses into SQLite with FTS
5. Write a manifest: region id, name, version (date), file sizes, checksums (SHA-256), bounding box
6. Upload to CDN and update `catalog.json` on the Replit server

The app must verify checksums after download and keep the old pack until the new one is fully verified.

---

## 6. Key feature logic

### Saved places: "route always ready"
1. On save, convert the address to exact coordinates on the device (offline geocode).
2. Pin the pack that covers the place: the user can't delete it while the place is saved.
3. Precompute and store a route from Home to each saved place. Rebuild after every pack update.
4. When used: route live from current GPS. If live routing fails, use the stored route plus a compass arrow to the place.
5. If a place falls outside the installed packs, show "Outside your packs, tap to add [Region]".

### First-launch airplane mode test
- Apps can't turn on Airplane Mode, so prompt the user to do it, with simple iOS/Android instructions.
- Detect offline state (native network status plugin; on web `navigator.onLine` plus a failed ping).
- When offline is detected: turn the status pill green, then auto-run a demo: show the nearest hospital and draw a route home.
- 3-step progress: Pack downloaded → Airplane Mode on → Offline route test passed. Skippable.

### Tiers
| | Essential (one-time) | Family (higher price) |
|---|---|---|
| Saved places | 5 | Unlimited |
| Regions | 1 to 2 | All |
| Updates | 1 year | Monthly, ongoing |
| Family sharing | No | Yes (Phase 4) |

**Free in every tier, never locked:** SOS, Get me home, Nearest help, Emergency card, Compass. Store limits in one config file so they're easy to change.

### Default packs on first launch
1. The app installs with no maps. On first launch, detect location and suggest the user's state.
2. Also suggest neighbors when it makes sense: home within ~25 miles of a state line, or a saved place in another state (e.g. Maryland + D.C. for the D.C. area). These count toward the included regions.
3. Download over Wi-Fi by default; always show the size before starting.
4. If the user moves into an area with no pack, the status pill turns amber ("No map for this area") and the app offers that state as soon as it's online.

### Extra state packs (paid add-ons)
While online, any user can browse a U.S. map / list of states on the Packs screen, pick a state, and buy and download it.

| Product | Type | Price (set in config) |
|---|---|---|
| Single extra state | One-time unlock, includes updates for the same period as the user's tier | [PRICE] |
| Regional bundle (e.g. "Mid-Atlantic", "Gulf Coast", "West Coast", 4 to 6 states) | One-time unlock | [PRICE], about 3× a single state |
| Travel Pass | Any state for 30 days, then the packs stay usable but stop updating | [PRICE] |
| Upgrade to Family | Unlocks all states | [PRICE] minus a credit for add-ons already bought (show this) |

Rules:
- Purchases go through Apple App Store and Google Play in-app purchase (non-consumable products for states/bundles). Check each store's current rules on digital unlocks and outside payment links before launch; keep payment logic behind one `BillingService` interface.
- Restore purchases on a new device (store receipt + license key from the Replit server).
- Purchased packs never stop working offline, even if a license check fails. Never lock a pack while the device is offline.
- Smart upsell: when a user buys their 3rd add-on, or the add-ons' total gets close to the Family price, show "Get all states with Family" with the credit applied. Show this once, not repeatedly.
- **No disaster price gouging:** never raise prices based on events. Optional config flag `disasterUnlock`: when turned on by me for a declared disaster area, that state's pack downloads free for everyone for 30 days. (Good for trust and press.)
- Packs screen shows: Included (with tier), Purchased, Available (with price and size), and a "Bundles" row.

---

## 7. UI style guide (follow exactly)

### Design principles
- **Calm under pressure**: a panicked user finds help in one tap.
- **Battery first**: dark theme by default.
- **Big targets**: minimum touch target 44×44 px, primary buttons 52 to 60 px tall.
- **Readable outdoors**: high contrast, text at least 4.5:1 contrast.
- **Smooth on cheap phones**: 60 fps map, under 2 s cold start target, no heavy animations.

### Color tokens
| Token | Hex | Use |
|---|---|---|
| `bg` | `#0F1419` | App background, sheets, top cards |
| `surface` | `#17202A` | Cards, list items, map base |
| `surface-2` | `#1C2733` | Map blocks / raised areas |
| `border` | `#2C3A48` | Card and input borders |
| `text` | `#E8EDF2` | Primary text |
| `text-2` | `#C9D2DB` | Secondary text |
| `text-muted` | `#9AA6B2` | Labels, captions |
| `accent` | `#FF7A1A` | Primary action (Get me home, Start route, Go), route line |
| `accent-text` | `#FF8A3D` | Accent text and links on dark |
| `on-accent` | `#1A0E04` | Text on accent buttons |
| `accent-soft` | `#1E1710` bg / `#5A3A1A` border / `#FFB07A` text | Highlight cards (selected, upgrade, emergency card) |
| `danger` | `#E5484D` | SOS button, blocked roads |
| `danger-soft` | `#3A1416` bg / `#8A2A2E` border / `#FFC2C4` text | Warnings, "Mark road blocked" |
| `success` | `#4ADE80` dot / `#12301F` bg / `#2E7D4F` border / `#7BE0A2` text | "Offline ready", "Route always ready" |
| `info` | `#4DA3FF` | My location dot, trail, water, updates |
| `info-soft` | `#102639` bg / `#2B5C8A` border / `#B8C7D6` text | Info banners |
| `warning` | `#FFB020` | Fuel, pharmacy icons |

Category colors: Hospital = danger (`#FF6B70` icon), Shelter = success, Water = info, Fuel/Pharmacy = warning.

### Typography
- Body/UI: **Inter** (400, 500, 600, 700, 800)
- Headings, big numbers (distance, ETA): **Space Grotesk** (600, 700)
- Bundle fonts locally (no Google Fonts CDN, because the app must work offline)
- Sizes: screen title 22, onboarding title 28, nav distance 26, ETA 24, body 15, secondary 13, label/caption 12 (uppercase labels: 12, weight 700, letter-spacing 0.8 px)

### Shape and spacing
- Spacing scale: 4, 8, 10, 12, 14, 16, 20, 24
- Screen side padding: 16 px. Safe-area aware top and bottom.
- Radius: chips 999 px, small buttons 10 to 12, cards 16, bottom sheet 24 (top corners), big action buttons 14 to 16
- Cards: `surface` fill, 1 px `border`, 14 px padding
- Icons: inline stroke SVG (e.g. Lucide), 2 to 2.4 stroke, 20 to 24 px. **No emoji.**

### Components
- **Status pill** (top right): green dot + "Offline ready · [Region]"; amber when the pack is outdated, red when there's no pack for the current location
- **Search bar**: 52 px, `bg` fill, magnifier icon, placeholder "Search address or place (works offline)"
- **Bottom sheet** (home): handle, then a row with `Get me home` (accent, flex) and `SOS` (danger, 96 px wide), then the "Find help near me" label and a 4-column grid of help tiles (78 px tall, icon + label)
- **Bottom nav**: Map, Help, Trail, Packs, Me; active = `accent-text`, inactive = `text-muted`
- **Map floating buttons**: 48 px square, compass and re-center, right side
- **Help list item**: 44 px icon tile (category soft bg) + name + subtitle + right-aligned distance (bold) and bearing/ETA
- **Nav instruction card** (top): 52 px accent maneuver icon, distance in Space Grotesk 26, street in 15
- **Reroute banner**: danger-soft pill, "Rerouted around blocked road"
- **Nav bottom sheet**: ETA, drive/walk segmented toggle, 3-button grid: Mark road blocked (danger-soft), Backtrack trail, End route; battery-saver footnote
- **SOS button**: 190 px circle, danger fill, 10 px darker ring, "SOS" 40 px weight 800, "Hold 3 seconds"; fills a progress ring while held; haptic feedback
- **Pack row**: status dot + name + subtitle + size; update banner in info-soft
- **Saved place row**: icon tile + name + "Route always ready" (success text) + `Go` button; out-of-pack rows use an accent-soft border and an amber hint
- **Upgrade card**: accent-soft card, 2-column benefits, full-width accent button

### Screens (match the approved design canvas; on tablets, adapt each to the split view in section 1)
0. First launch: airplane mode test
1. Home map (offline)
2. Nearest help
3. Get me home navigation (avoids blocked roads, shows trail)
4. SOS + emergency card + tools (Flashlight, Loud alarm, First aid)
5. Offline map packs (storage meter, update banner, installed, add region, Wi-Fi-only toggle, language)
6. Saved places (tiered)

### Map style
- Dark custom MapLibre style matching the tokens: land `#17202A`, buildings `#1C2733`, parks `#16352E`, minor roads `#26323E`, major roads `#2C3A48` to `#3A4B5C`, labels `#C9D2DB` with a dark halo
- Route line: accent, 8 px, round caps. Trail: info, dotted. Blocked road: danger, thick, with an X marker.
- Emergency POIs: rounded-square markers (34 px, radius 10) in category color with a white icon and a small dark label

### Accessibility
- Real `<button>` and `<a>` elements, `aria-label` on icon-only buttons
- Respects system font scaling up to 200% without breaking layouts
- Never rely on color alone: icons + text labels on every category
- Voice guidance for turns (on-device text-to-speech)

---

## 8. Performance and reliability targets
- Works on Android 9+ and iOS/iPadOS 15+ phones and tablets, including phones with 2 to 3 GB RAM and budget Android tablets
- Map stays near 60 fps on mid-range phones; cap tile detail at low zoom
- Search results under 300 ms offline
- Route calculation under 2 s for 50 km in-region
- App bundle (without packs) as small as possible; report the size each phase
- Crash-safe: if any feature fails, Home, SOS and the Emergency card still open

---

## 9. Testing
- Unit tests for routing wrapper, search, saved-place logic, tier limits
- An "offline e2e" test run with the network blocked
- Manual test checklist per phase (I'll test on a real phone in airplane mode)

---

## 10. Project structure (suggested)
```
/app        React + Capacitor app
/server     Replit backend (landing, Stripe, license, catalog)
/pipeline   OSM -> pack build scripts
/packs      local test pack (git-ignored)
/docs       SPEC.md, decisions log
```

---

## Start now
Begin with **Phase 1**. First, give me a short plan: the steps, the routing engine options you'll test, and anything you need from me (e.g. accounts). Then build it.
