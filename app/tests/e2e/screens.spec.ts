/**
 * Marketing screenshots for the landing page (run: SCREENSHOTS=1 npm run e2e -- screens).
 * Real app, real Maryland pack, network off; saved at 2x to ../server/public/img/.
 */
import { expect, test } from '@playwright/test';
import { phoneContext } from './phone';

const OUT = '../server/public/img';
test.skip(!process.env.SCREENSHOTS, 'set SCREENSHOTS=1 to capture landing-page screenshots');

test('landing page screenshots', async ({ baseURL }) => {
  const context = await phoneContext(baseURL, { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  const page = context.pages()[0] ?? (await context.newPage());
  await page.goto('/?simulate=1');
  await page.evaluate(async () => navigator.serviceWorker.ready);
  await page.reload();
  await page.getByTestId('install-pack').click();
  await page.getByTestId('download-now').click();
  await expect(page.getByTestId('status-pill')).toContainText('Offline ready', { timeout: 8 * 60_000 });
  await context.setOffline(true);
  // Hide test-only controls (simulated GPS) from marketing shots; toggled around the one click that needs them.
  await page.addStyleTag({ content: 'html.shots [data-testid=nav-simulate], html.shots [data-testid=sim-note] { display: none !important; }' });
  const hideTestUi = (on: boolean) => page.evaluate((v) => document.documentElement.classList.toggle('shots', v), on);
  await hideTestUi(true);

  // Home: map + Get me home / SOS / help tiles.
  await page.waitForTimeout(2500);
  await page.screenshot({ path: `${OUT}/home.png` });

  // Route preview to the hospital.
  await page.getByRole('searchbox').fill('johns hopkins hospital');
  await page.getByTestId('search-results').getByRole('button').first().click();
  await page.getByTestId('route-go').click();
  await expect(page.getByTestId('route-summary')).toBeVisible();
  await page.waitForTimeout(2000);
  await page.screenshot({ path: `${OUT}/route.png` });

  // Turn-by-turn (simulated GPS).
  await hideTestUi(false);
  await page.getByTestId('nav-simulate').click();
  await hideTestUi(true);
  await page.waitForTimeout(9000);
  await page.screenshot({ path: `${OUT}/navigation.png` });
  await page.getByTestId('nav-end').click();

  // Nearest help.
  await page.getByTestId('tab-help').click();
  await expect(page.getByTestId('help-panel').locator('li').first()).toBeVisible();
  await page.screenshot({ path: `${OUT}/help.png` });

  // SOS with an example emergency card.
  await page.getByTestId('tab-me').click();
  await page.getByPlaceholder('Contact 1 name').fill('Jordan');
  await page.getByPlaceholder('Phone number').first().fill('4105550100');
  await page.getByLabel('Name', { exact: true }).fill('Sam Rivera');
  await page.getByLabel('Blood type', { exact: true }).fill('O+');
  await page.getByLabel('Allergies', { exact: true }).fill('Penicillin');
  await page.getByLabel('Family meeting point', { exact: true }).fill('Lincoln Elementary, front gate');
  await page.getByTestId('tab-map').click();
  await page.getByTestId('open-sos').click();
  await page.screenshot({ path: `${OUT}/sos.png` });
  await context.close();
});
