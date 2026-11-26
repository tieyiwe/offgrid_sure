// Dev helper: expose a locally built pack (../packs/<id>) to the dev server at /packs/<id>/.
// In production packs come from the CDN; this only stands in for that during development.
import { existsSync, mkdirSync, rmSync, symlinkSync } from 'node:fs';
import { resolve } from 'node:path';

const id = process.argv[2] ?? 'us-md';
const src = resolve(import.meta.dirname, '../../packs', id);
const dest = resolve(import.meta.dirname, '../public/packs', id);
if (!existsSync(src)) throw new Error(`Pack not found: ${src}. Build it with pipeline/build_pack.sh first.`);
mkdirSync(resolve(dest, '..'), { recursive: true });
rmSync(dest, { force: true, recursive: true });
symlinkSync(src, dest, 'dir');
console.log(`Linked ${src} -> ${dest}`);
