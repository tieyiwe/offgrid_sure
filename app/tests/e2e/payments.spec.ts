/**
 * Paid maps, end to end with the server mocked (no Stripe, no money):
 *  1. Pick a state first, then a plan: the plans screen names the state.
 *  2. After checkout, one tap downloads that state.
 *  3. Restore on another phone when the plan's phones are all used: pick the one to replace.
 *  4. "Lost your code?" sends the receipt again.
 * Runs only against a build with VITE_PAYMENTS=on (PAY_URL, see npm script test:pay).
 */
import { expect, type Page, test } from '@playwright/test';
import { phoneContext } from './phone';

const PAY_URL = process.env.PAY_URL ?? (process.env.PAY_E2E ? 'http://localhost:4174' : undefined);
test.skip(!PAY_URL, 'needs a VITE_PAYMENTS=on build at PAY_URL');
test.setTimeout(3 * 60_000);

const token = (tier: number, states: string[]) =>
  `${Buffer.from(JSON.stringify({ code: 'K7QM-3XRD-9PQA', tier, states, device: 'x' })).toString('base64url')}.sig`;

async function mockApi(page: Page, seen: string[]): Promise<void> {
  let restores = 0;
  await page.route('**/api/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    const body = route.request().postDataJSON() as Record<string, unknown> | null;
    seen.push(`${path} ${JSON.stringify(body)}`);
    const reply = (status: number, json: unknown) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(json) });
    if (path === '/api/checkout') return reply(200, { url: 'https://checkout.stripe.com/c/pay/test' });
    if (path === '/api/license') return reply(200, { token: token(1, []) });
    if (path === '/api/assign') return reply(200, { token: token(1, ['us-md']) });
    if (path === '/api/restore') {
      // First try: both of the Family plan's phones... are used (limit 5 shown as 2 for brevity).
      if (restores++ === 0) {
        return reply(409, { error: 'devices-full', limit: 2, devices: [
          { id: 'aaaaaaaa', label: 'iPhone · Safari', seen: Date.UTC(2026, 10, 2) },
          { id: 'bbbbbbbb', label: 'Android · Chrome', seen: Date.UTC(2026, 11, 1) }] });
      }
      return reply(200, { token: token(2, ['us-md']) });
    }
    if (path === '/api/find-code') return reply(200, { ok: true });
    return reply(404, { error: 'not-found' });
  });
}

test('pick a state, pay, and the download starts from the thank-you screen', async () => {
  const context = await phoneContext(PAY_URL);
  const page = context.pages()[0] ?? (await context.newPage());
  const seen: string[] = [];
  await mockApi(page, seen);
  // Stripe's page: send the buyer straight back as Stripe would after paying.
  await context.route('https://checkout.stripe.com/**', (route) =>
    route.fulfill({ status: 302, headers: { location: `${PAY_URL}/#paid=cs_test_123` } }));
  await page.goto('/');

  await expect(page.getByTestId('see-plans')).toContainText('See plans and prices'); // buying is visible from the first screen
  await page.getByTestId('install-pack').click(); // Maryland is suggested from GPS
  await expect(page.getByTestId('plans-screen')).toBeVisible();
  await expect(page.getByTestId('plans-for')).toContainText('Maryland');
  await expect(page.getByTestId('plan-1')).toContainText('The Maryland map');

  // News is opt-in: unticked until the buyer ticks it, and only then sent with the checkout.
  await expect(page.getByTestId('news-optin').getByRole('checkbox')).not.toBeChecked();
  await page.getByTestId('news-optin').getByRole('checkbox').check();
  await page.getByTestId('buy-1').click();
  await expect(page.getByTestId('plans-thanks')).toContainText('K7QM-3XRD-9PQA');
  expect(seen.some((s) => s.startsWith('/api/license') && /"device":"[a-f0-9]{32}"/.test(s))).toBe(true);
  expect(seen.find((s) => s.startsWith('/api/checkout'))).toContain('"news":true');
  await page.getByTestId('thanks-continue').click();
  await page.getByTestId('download-now').click();
  await expect(page.getByTestId('status-pill')).toContainText('Offline ready', { timeout: 8 * 60_000 });
  expect(seen.some((s) => s.startsWith('/api/assign'))).toBe(true);
  await context.close();
});

test('restore on a new phone: choose which phone to replace; lost code email', async () => {
  const context = await phoneContext(PAY_URL);
  const page = context.pages()[0] ?? (await context.newPage());
  const seen: string[] = [];
  await mockApi(page, seen);
  await page.goto('/#plan=2'); // the website's "Get Family" button
  await expect(page.getByTestId('plan-2')).toHaveClass(/ring-2/);

  await page.getByText('I have a restore code').click();
  await page.getByLabel('Restore code').fill('K7QM-3XRD-9PQA');
  await page.getByRole('button', { name: 'Unlock' }).click();
  await expect(page.getByTestId('devices-full')).toContainText('Android · Chrome');
  await page.getByRole('button', { name: /iPhone · Safari/ }).click();
  await expect(page.getByTestId('plans-screen')).toBeHidden();
  expect(seen.filter((s) => s.startsWith('/api/restore')).at(-1)).toContain('"replace":"aaaaaaaa"');

  await page.goto('/#plan=1');
  await page.getByText('I have a restore code').click();
  await page.getByTestId('lost-code').locator('summary').click();
  await page.getByLabel('Email used at checkout').fill('me@example.com');
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(page.getByTestId('lost-code')).toContainText('on its way');
  await context.close();
});
