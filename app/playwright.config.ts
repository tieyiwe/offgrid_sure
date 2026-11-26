import { defineConfig } from '@playwright/test';

// The offline e2e runs against the production build (service worker included) served by
// `vite preview`, which also serves the locally built pack at /packs/<id>/.
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 10 * 60_000,
  expect: { timeout: 30_000 },
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: 'http://localhost:4173',
    geolocation: { latitude: 39.2858, longitude: -76.6131 }, // Baltimore Inner Harbor
    permissions: ['geolocation'],
    locale: 'en-US',
    // Optional: point at a pre-installed Chromium instead of `npx playwright install`.
    launchOptions: { executablePath: process.env.CHROMIUM_PATH || undefined },
  },
  webServer: {
    command: 'npx vite build && npx vite preview --port 4173 --strictPort',
    url: 'http://localhost:4173',
    reuseExistingServer: true,
    timeout: 180_000,
  },
});
