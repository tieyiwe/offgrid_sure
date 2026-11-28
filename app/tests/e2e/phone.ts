/**
 * Browser context that behaves like an installed phone app: a real on-disk profile
 * (incognito contexts keep storage in memory, which can't hold large packs), Baltimore GPS.
 */
import { chromium, type BrowserContext } from '@playwright/test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export async function phoneContext(baseURL: string | undefined, extra: Parameters<typeof chromium.launchPersistentContext>[1] = {}): Promise<BrowserContext> {
  return chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), 'ogs-e2e-')), {
    baseURL,
    executablePath: process.env.CHROMIUM_PATH || undefined,
    geolocation: { latitude: 39.2858, longitude: -76.6131 }, // Baltimore Inner Harbor
    permissions: ['geolocation'],
    locale: 'en-US',
    ...extra,
  });
}
