/**
 * Dev/demo stand-in for the pack CDN: serves locally built packs from ../packs at /packs/<id>/.
 * Used by `vite` and `vite preview` (and so by the e2e test). Production packs come from the CDN.
 */
import { createReadStream, statSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { resolve, sep } from 'node:path';
import type { Plugin } from 'vite';

const PACKS_DIR = resolve(import.meta.dirname, '../packs');

function servePack(req: IncomingMessage, res: ServerResponse, next: () => void): void {
  const url = new URL(req.url ?? '/', 'http://localhost');
  if (!url.pathname.startsWith('/packs/')) return next();
  const file = resolve(PACKS_DIR, decodeURIComponent(url.pathname.slice('/packs/'.length)));
  if (!file.startsWith(PACKS_DIR + sep)) {
    res.statusCode = 403;
    res.end();
    return;
  }
  try {
    const { size } = statSync(file);
    res.setHeader('Content-Length', size);
    res.setHeader('Content-Type', file.endsWith('.json') ? 'application/json' : 'application/octet-stream');
    res.setHeader('Cache-Control', 'no-store');
    createReadStream(file).pipe(res);
  } catch {
    res.statusCode = 404;
    res.end();
  }
}

export function packServer(): Plugin {
  return {
    name: 'offgridsure-pack-server',
    configureServer: (server) => void server.middlewares.use(servePack),
    configurePreviewServer: (server) => void server.middlewares.use(servePack),
  };
}
