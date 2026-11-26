/**
 * Where packs are downloaded from. Phase 1: the dev/demo server serves a locally built pack
 * at /packs/<id>/ (see scripts/link-pack.mjs). Phase 3 replaces this with the CDN catalog.
 */
export const DEFAULT_PACK = { id: 'us-md', name: 'Maryland', baseUrl: '/packs/us-md/' } as const;
