import { defineConfig } from '@playwright/test';
import base from './playwright.config';

// Paid-maps e2e: a separate build with VITE_PAYMENTS=on, served on port 4174 (Stripe mocked in the test).
export default defineConfig({
  ...base,
  testMatch: 'payments.spec.ts',
  use: { ...base.use, baseURL: 'http://localhost:4174' },
  webServer: {
    command: 'VITE_PAYMENTS=on npx vite build --outDir ../.dist-pay --emptyOutDir && npx vite preview --outDir ../.dist-pay --port 4174 --strictPort --bypass-lock',
    url: 'http://localhost:4174',
    reuseExistingServer: true,
    timeout: 180_000,
    env: { PAY_URL: 'http://localhost:4174' },
  },
});
