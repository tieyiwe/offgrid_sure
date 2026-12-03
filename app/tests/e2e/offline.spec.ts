/**
 * Offline proof (SPEC Phase 1): install the Maryland pack, cut the network completely,
 * reload, then search and route. Every response after going offline must come from the
 * service worker or on-device storage; nothing may reach the network.
 * Also captures the four required layouts and checks a route survives rotation/resizing.
 */
import { expect, type Page, test } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { phoneContext } from './phone';

const SHOTS = 'test-results/layouts';
const LAYOUTS = [
  { name: 'phone-small-360x640', width: 360, height: 640 },
  { name: 'phone-large-430x932', width: 430, height: 932 },
  { name: 'tablet-10in-800x1280', width: 800, height: 1280 },
  { name: 'tablet-12in-landscape-1366x1024', width: 1366, height: 1024 },
  { name: 'phone-landscape-932x430', width: 932, height: 430 },
];

async function waitForServiceWorker(page: Page): Promise<void> {
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  // The first load is not controlled by the SW yet; reload so the app shell comes from cache.
  await page.reload();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
}

/** The map canvas must fill its container and show real content (not one flat colour). */
async function expectMapRendered(page: Page): Promise<void> {
  const canvas = page.locator('canvas.maplibregl-canvas');
  await expect(canvas).toBeVisible();
  const box = await canvas.boundingBox();
  expect(box!.height).toBeGreaterThan(300);
  await page.waitForTimeout(1500);
  const shot = await canvas.screenshot();
  // A blank map compresses to almost nothing; real tiles with roads and labels do not.
  expect(shot.byteLength, 'map canvas looks empty').toBeGreaterThan(40_000);
}

test('installs the pack, then searches and routes with the network disabled', async ({ baseURL }) => {
  const context = await phoneContext(baseURL);
  // Record screen wake-lock requests (keep-screen-on like a GPS app).
  await context.addInitScript(() => {
    const w = window as unknown as { __wakeLocks: number };
    w.__wakeLocks = 0;
    const real = navigator.wakeLock?.request.bind(navigator.wakeLock);
    if (real) navigator.wakeLock.request = (type?: 'screen') => { w.__wakeLocks++; return real(type); };
  });
  const page = context.pages()[0] ?? (await context.newPage());
  await page.setViewportSize({ width: 430, height: 932 });
  await page.goto('/?simulate=1'); // enables the simulated-GPS test drive in production builds
  await waitForServiceWorker(page);

  // 1. Install (online).
  // Not on known Wi-Fi: a nudge toward Wi-Fi, never a wall. "Wait" starts nothing; "Download now" does.
  await page.getByTestId('install-pack').click();
  await expect(page.getByTestId('data-prompt')).toContainText('Wi-Fi is usually faster');
  await page.getByTestId('wait-wifi').click();
  await expect(page.getByTestId('data-prompt')).toBeHidden();
  await expect(page.getByTestId('install-pack')).toBeEnabled();
  await page.getByTestId('install-pack').click();
  await page.getByTestId('download-now').click();
  await expect(page.getByTestId('status-pill')).toContainText('Offline ready', { timeout: 8 * 60_000 });

  // 1a. First map on this phone: the quick start asks for an Airplane-mode test, and its badge
  // turns green as soon as the connection drops.
  const quick = page.getByTestId('quickstart-screen');
  await expect(quick).toContainText('test it with no signal');
  await expect(page.getByTestId('quickstart-status')).toContainText('still connected');
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/quickstart-online.png` });
  await context.setOffline(true);
  await expect(page.getByTestId('quickstart-status')).toContainText('You’re offline'.replace('’', "'"));
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/quickstart-offline.png` });
  await context.setOffline(false);
  await page.getByTestId('quickstart-go').click();
  await expect(quick).toBeHidden();

  // 1b. One-tap map update: the server now offers a newer version of the same region.
  await page.route('**/packs/us-md/manifest.json', async (route) => {
    const res = await route.fetch();
    const manifest = await res.json();
    await route.fulfill({ response: res, json: { ...manifest, version: '2099-01-01T00:00Z' } });
  });
  await page.reload();
  await page.getByTestId('pack-update').getByRole('button', { name: 'Update' }).click();
  await page.getByTestId('download-now').click();
  await expect(page.getByText('Maryland map updated.')).toBeVisible({ timeout: 8 * 60_000 });
  await page.unroute('**/packs/us-md/manifest.json');

  // 1c. Multi-state: add Delaware from the Packs tab; Maryland keeps working.
  await page.getByTestId('tab-packs').click();
  await page.getByRole('button', { name: 'Download Delaware' }).click();
  await page.getByTestId('download-now').click();
  await expect(page.getByTestId('installed-us-de')).toBeVisible({ timeout: 4 * 60_000 });
  await expect(page.getByTestId('installed-us-md')).toBeVisible();
  await page.getByTestId('tab-map').click();

  // The guide shows only once, but stays reachable from the Me tab.
  await expect(page.getByTestId('quickstart-screen')).toBeHidden();

  // 1d. Switch between the two maps, and back again (twice: the second return used to be the reported bug).
  for (const [id, name] of [['us-de', 'Delaware'], ['us-md', 'Maryland'], ['us-de', 'Delaware'], ['us-md', 'Maryland']]) {
    await page.getByTestId('status-pill').click();
    await page.getByTestId(`switch-${id}`).click();
    await expect(page.getByTestId('status-pill')).toContainText(name);
  }

  // 2. Cut the network: from here on, any request that reaches the network fails.
  await context.setOffline(true);
  const networkHits: string[] = [];
  page.on('response', (r) => {
    const url = r.url();
    if (!r.fromServiceWorker() && /^https?:/.test(url)) networkHits.push(url);
  });
  await page.reload();
  await expect(page.getByTestId('status-pill')).toContainText('Offline ready · Maryland');
  await page.mouse.click(5, 300); // a tap, as some browsers grant the lock only after one
  await expect.poll(() => page.evaluate(() => (window as unknown as { __wakeLocks: number }).__wakeLocks)).toBeGreaterThan(0);
  await expect(page.locator('.maplibregl-ctrl-attrib')).toContainText('OpenStreetMap');
  await expectMapRendered(page);

  // 3. Offline search.
  const box = page.getByRole('searchbox');
  await box.click();
  // Phone: the full-screen search view opens so results sit above the keyboard.
  await expect(page.getByTestId('search-screen')).toBeVisible();
  await box.fill('johns hopkins hosp');
  const results = page.getByTestId('search-results');
  await expect(results).toContainText('Johns Hopkins Hospital');
  await results.getByRole('button').filter({ hasText: 'Johns Hopkins Hospital' }).first().click();

  // 4. Offline routing, drive then walk.
  await page.getByTestId('route-go').click();
  const summary = page.getByTestId('route-summary');
  await expect(summary).toBeVisible();
  const driveSteps = await page.getByTestId('route-steps').locator('li').count();
  expect(driveSteps).toBeGreaterThan(2);
  await page.getByRole('radio', { name: 'Walk' }).click();
  await expect(page.getByRole('radio', { name: 'Walk' })).toHaveAttribute('aria-checked', 'true');
  await expect(summary).toBeVisible();

  // 5. Layout screenshots; the active route must survive every resize ("rotation").
  mkdirSync(SHOTS, { recursive: true });
  for (const l of LAYOUTS) {
    await page.setViewportSize({ width: l.width, height: l.height });
    await expect(page.getByTestId('route-summary')).toBeVisible();
    await page.waitForTimeout(1200); // let tiles settle for the screenshot
    await expectMapRendered(page);
    await page.screenshot({ path: `${SHOTS}/${l.name}.png` });
  }

  // 6. Turn-by-turn navigation with a simulated drive.
  await page.setViewportSize({ width: 430, height: 932 });
  await page.getByRole('radio', { name: 'Drive' }).click();
  await expect(page.getByTestId('route-summary')).toBeVisible();
  await page.getByTestId('nav-simulate').click();
  const card = page.getByTestId('nav-card');
  await expect(card).toBeVisible();
  await expect(card.locator('p').first()).toHaveText(/\d/); // distance to the next maneuver
  const first = await card.innerText();
  await expect.poll(async () => card.innerText(), { timeout: 15_000 }).not.toBe(first); // it moves
  await expect(page.getByTestId('nav-sheet')).toContainText('Johns Hopkins Hospital');
  await page.screenshot({ path: `${SHOTS}/navigation-phone-430x932.png` });
  await page.getByTestId('nav-end').click();
  await expect(card).toHaveCount(0);

  // 6b. Search and routing in the second state (Dover, Delaware), fully offline.
  await page.getByRole('searchbox').click();
  await page.getByRole('searchbox').fill('dover delaware');
  await expect(page.getByTestId('search-results')).toContainText('Dover');
  // 6c. Across the state line: Baltimore (Maryland map) to Dover (Delaware map), joined offline.
  await page.getByTestId('search-results').getByRole('button').filter({ hasText: 'Dover' }).first().click();
  await page.getByRole('radio', { name: 'Drive' }).click();
  await page.getByTestId('route-go').click();
  await expect(page.getByTestId('route-summary')).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId('route-steps')).toContainText('Entering Delaware');
  await page.screenshot({ path: `${SHOTS}/cross-state-route-phone.png` });
  await page.getByTestId('tab-map').click();
  await page.goto(page.url()); // fresh home screen for the next steps (offline: served by the service worker)
  await expect(page.getByTestId('status-pill')).toContainText('Offline ready');

  // 7. The destination is now in the recent list.
  await expect(page.getByTestId('recents')).toContainText('Johns Hopkins Hospital');

  // 7a. Two maps on the phone: the status pill lists both; tapping one jumps the map there.
  await page.getByTestId('status-pill').click();
  const switcher = page.getByTestId('map-switcher');
  await expect(switcher).toContainText('Your 2 maps');
  await switcher.getByTestId('switch-us-de').click();
  await expect(page.getByTestId('status-pill')).toContainText('Offline ready · Delaware', { timeout: 10_000 });
  await page.getByTestId('status-pill').click();
  await page.getByTestId('switch-us-md').click();
  await expect(page.getByTestId('status-pill')).toContainText('Offline ready · Maryland', { timeout: 10_000 });

  // 7a2. Searching a state that isn't downloaded explains why and offers its map.
  await page.getByRole('searchbox').click();
  await page.getByRole('searchbox').fill('500 Congress Ave, Austin, TX');
  const outside = page.getByTestId('outside-maps');
  await expect(outside).toContainText("You haven't downloaded the Texas map");
  await expect(outside).toContainText('Delaware and Maryland');
  await outside.getByTestId('get-missing-map').click();
  await expect(page.getByTestId('add-states').getByRole('searchbox')).toHaveValue('Texas');
  await page.getByTestId('tab-map').click();
  await page.getByRole('button', { name: 'Clear search' }).first().click().catch(() => undefined);

  // 7b. EV charging stations are on the map data, with proper names, in Help.
  await page.getByTestId('tab-help').click();
  await page.getByTestId('help-panel').getByRole('tab', { name: 'EV charging' }).click();
  await expect(page.getByTestId('help-panel').locator('li').first()).toContainText('EV charging');
  await page.getByTestId('tab-map').click();

  // 8. Help tab: nearest hospitals from the offline map, routable in one tap.
  await page.getByTestId('tab-help').click();
  const help = page.getByTestId('help-panel');
  await expect(help.locator('li').first()).toBeVisible();
  expect(await help.locator('li').count()).toBeGreaterThan(3);
  await page.screenshot({ path: `${SHOTS}/help-phone-430x932.png` });
  await help.getByRole('tab', { name: 'Pharmacy' }).click();
  await expect(help.locator('li').first()).toBeVisible();

  // 9. Me tab: an SOS contact and home; Get me home then routes and navigates.
  // A virtual authenticator stands in for the phone's fingerprint sensor (used in 9b).
  const cdp = await context.newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true },
  });
  await page.getByTestId('tab-me').click();
  await page.getByPlaceholder('Contact 1 name').fill('Alex');
  await page.getByPlaceholder('Phone number').first().fill('+1 410 555 0100');
  await page.getByRole('button', { name: 'Use map center' }).click();

  // 9b. Emergency QR (offline, plain text) and phone-lock protection. A virtual
  //     authenticator stands in for the fingerprint sensor.
  // Nothing public filled in yet: no QR, and the lock refuses with a hint instead of locking.
  await expect(page.getByTestId('emergency-qr').getByRole('img')).toHaveCount(0);
  await page.getByTestId('lock-enable').click();
  await expect(page.getByTestId('lock-need-public')).toContainText('tick “Public”');
  await expect(page.getByTestId('lock-now')).toHaveCount(0);
  await page.getByLabel('Blood type', { exact: true }).fill('O+');
  await expect(page.getByTestId('emergency-qr').getByRole('img')).toBeVisible();
  await expect(page.getByTestId('lock-need-public')).toHaveCount(0);
  await page.getByTestId('lock-enable').click();
  await page.getByTestId('lock-now').click();
  await expect(page.getByTestId('public-card')).toContainText('O+'); // public stays readable
  await expect(page.getByPlaceholder('Contact 1 name')).toHaveCount(0); // private is hidden
  await page.getByTestId('unlock').click();
  await expect(page.getByPlaceholder('Contact 1 name')).toHaveValue('Alex');
  await page.getByTestId('tab-map').click();
  await expect(page.getByTestId('get-me-home')).toHaveText(/Get me home/);

  // 10. SOS screen: contact listed, emergency tools present.
  await page.getByTestId('open-sos').click();
  await expect(page.getByTestId('sos-screen')).toContainText('Alex');
  await expect(page.getByRole('link', { name: 'Call 911' })).toHaveAttribute('href', 'tel:911');
  await page.screenshot({ path: `${SHOTS}/sos-phone-430x932.png` });
  await page.getByRole('button', { name: 'Close' }).click();

  // 10b. Emergency Prep Mode, offline: turning it on finds and routes the nearest hospital and
  //      shelter from the downloaded map; home, contacts and card already count as ready.
  await page.getByTestId('open-prep').click();
  await expect(page.getByTestId('prep-screen')).toBeVisible();
  await page.getByTestId('prep-toggle').click();
  await expect(page.getByTestId('prep-toggle')).toHaveText('Turn off');
  await expect(page.getByTestId('prep-route-hospital')).toBeVisible();
  await expect(page.getByTestId('prep-route-home')).toBeVisible();
  await expect(page.getByTestId('prep-check-home')).not.toContainText('Fix');
  await expect(page.getByTestId('prep-check-routes')).not.toContainText('Fix');
  await page.getByTestId('prep-screen').getByRole('checkbox', { name: /^Water/ }).check();
  await page.screenshot({ path: `${SHOTS}/prep-phone-430x932.png` });
  await page.getByTestId('prep-route-hospital').click(); // one tap: routed on the map
  await expect(page.getByTestId('prep-screen')).toHaveCount(0);
  await expect(page.getByTestId('route-panel')).toBeVisible();
  await page.goBack(); // phone Back returns to Prep, then the home sheet
  await expect(page.getByTestId('prep-screen')).toBeVisible();
  await expect(page.getByTestId('prep-screen').getByRole('checkbox', { name: /^Water/ })).toBeChecked(); // kept on the device
  await page.getByRole('button', { name: 'Close' }).click();
  await expect(page.getByTestId('open-prep')).toContainText('On ·');

  // 11. Trail and Packs tabs render.
  await page.getByTestId('tab-trail').click();
  await page.getByTestId('trail-toggle').click();
  await expect(page.getByTestId('trail-toggle')).toHaveText(/Stop recording/);
  await page.getByTestId('tab-packs').click();
  await expect(page.getByTestId('packs-panel')).toContainText('Maryland');

  // 11b. Phone Back goes to the previous screen (like a native app), then asks before exiting.
  await page.goBack();
  await expect(page.getByTestId('trail-panel')).toBeVisible(); // Packs -> Trail (the real previous screen)
  await page.getByTestId('tab-map').click(); // home map: history starts over
  await page.getByTestId('tab-help').click();
  await page.getByTestId('tab-me').click();
  await page.goBack();
  await expect(page.getByTestId('help-panel')).toBeVisible(); // Me -> Help
  await page.getByTestId('tab-me').click();
  await page.getByRole('button', { name: 'Open SOS' }).click();
  await page.goBack();
  await expect(page.getByTestId('me-panel')).toBeVisible(); // SOS -> Me
  await page.getByTestId('back').click(); // on-screen arrow uses the same history
  await expect(page.getByTestId('help-panel')).toBeVisible(); // Me -> Help
  await page.goBack();
  await expect(page.getByTestId('get-me-home')).toBeVisible(); // Help -> home map
  await page.goBack();
  await expect(page.getByText('Press back again to exit')).toBeVisible();
  await page.waitForTimeout(2300); // re-arms the guard

  // 12. Typo-tolerant search.
  await page.getByTestId('tab-map').click();
  await page.getByRole('searchbox').fill('johns hopkns hospitl');
  await expect(page.getByTestId('search-note')).toContainText('johns hopkins hospital');
  await expect(page.getByTestId('search-results')).toContainText('Johns Hopkins Hospital');
  // Back from a place returns to the same results.
  await page.getByTestId('search-results').getByRole('button').first().click();
  await expect(page.getByTestId('route-panel')).toBeVisible();
  await page.goBack();
  await expect(page.getByTestId('search-results')).toContainText('Johns Hopkins Hospital');

  expect(networkHits, 'no request may reach the network while offline').toEqual([]);

  // 13. A second window (e.g. installed app + its browser tab) waits instead of asking to
  //     download again, and opens by itself when the first window closes.
  const second = await context.newPage();
  await second.goto('/');
  await expect(second.getByTestId('blocked-screen')).toContainText('open in another window');
  await page.close();
  await expect(second.getByTestId('status-pill')).toContainText('Offline ready · Maryland', { timeout: 30_000 });

  // 14. Self-repair: map files gone but still recorded as installed (seen on a real phone after an
  //     interrupted retry) -> a normal download screen, not a dead end.
  await second.evaluate(async () => {
    const packs = await (await navigator.storage.getDirectory()).getDirectoryHandle('packs');
    for await (const [name, h] of packs as unknown as AsyncIterable<[string, FileSystemHandle]>) {
      if (h.kind === 'directory') await packs.removeEntry(name, { recursive: true });
    }
  });
  await second.reload();
  await expect(second.getByTestId('install-pack')).toBeVisible();
  await context.close();
});
