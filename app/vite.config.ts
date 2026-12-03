/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import basicSsl from '@vitejs/plugin-basic-ssl';
import { VitePWA } from 'vite-plugin-pwa';
import { readFileSync } from 'node:fs';
import { packServer } from './packServer.ts';

/** Where the app is served from: '/' in dev, '/app/' behind the landing page (APP_BASE=/app/). */
const base = process.env.APP_BASE ?? '/';

/** App version shown to support ("0.1.0 · 2026-12-03"): package version plus build day. */
const pkgVersion = (JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string }).version;
const appVersion = `${pkgVersion} · ${new Date().toISOString().slice(0, 10)}`;

// The service worker precaches the whole app shell (JS, CSS, fonts, glyphs, wasm) so the app
// boots with zero network. Region packs are NOT precached: they are installed into OPFS by
// src/pack/packStore.ts and read from there.
export default defineConfig({
  base,
  define: { 'import.meta.env.VITE_APP_VERSION': JSON.stringify(appVersion) },
  plugins: [
    react(),
    packServer(),
    // `npm run dev:phone`: self-signed HTTPS so phones on the LAN get storage + GPS (secure context only).
    process.env.HTTPS ? basicSsl() : null,
    tailwindcss(),
    VitePWA({
      // The app shows its own "New version" bar (hooks/useUpdates.ts) and registers the SW itself.
      registerType: 'prompt',
      injectRegister: false,
      devOptions: { enabled: false },
      manifest: {
        name: 'OffgridSure',
        short_name: 'OffgridSure',
        description: 'No signal. Still sure of the way home.',
        theme_color: '#0F1419',
        background_color: '#0F1419',
        display: 'standalone',
        orientation: 'any',
        id: base,
        start_url: base,
        scope: base,
        lang: 'en',
        categories: ['navigation', 'travel', 'utilities'],
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: 'icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          { src: 'icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2,wasm,pbf,json}'],
        maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
        navigateFallback: `${base}index.html`,
        navigateFallbackDenylist: [/^\/packs\//],
      },
    }),
  ],
  optimizeDeps: { exclude: ['@sqlite.org/sqlite-wasm'] },
  worker: { format: 'es' },
  build: { target: 'es2022', chunkSizeWarningLimit: 1500 },
  server: { host: true },
  // `npm run serve` + a Cloudflare quick tunnel gives phones a real HTTPS address (installable, no warning).
  preview: { host: true, port: 4173, allowedHosts: ['.trycloudflare.com'] },
  test: { include: ['src/**/*.test.ts', 'bench/**/*.bench.test.ts'], environment: 'node' },
});
