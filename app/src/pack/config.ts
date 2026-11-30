/**
 * Region catalog. Packs are served from PACKS_BASE: the CDN in production (set
 * VITE_PACKS_BASE_URL at build time, e.g. the Cloudflare R2 public URL), or /packs on the
 * dev/demo server, which serves locally built packs.
 */
export interface CatalogEntry {
  id: string;
  name: string;
  baseUrl: string;
}

const PACKS_BASE = (import.meta.env.VITE_PACKS_BASE_URL as string | undefined)?.replace(/\/$/, '') ?? '/packs';
const entry = (id: string, name: string): CatalogEntry => ({ id, name, baseUrl: `${PACKS_BASE}/${id}/` });

/**
 * Every state plus D.C., alphabetical. A state whose pack isn't published yet simply has no
 * manifest on the CDN; the pickers hide it (see visibleEntries), so this list can lead the uploads.
 */
export const CATALOG: CatalogEntry[] = [
  entry('us-al', 'Alabama'),
  entry('us-ak', 'Alaska'),
  entry('us-az', 'Arizona'),
  entry('us-ar', 'Arkansas'),
  entry('us-ca', 'California'),
  entry('us-co', 'Colorado'),
  entry('us-ct', 'Connecticut'),
  entry('us-de', 'Delaware'),
  entry('us-dc', 'District of Columbia'),
  entry('us-fl', 'Florida'),
  entry('us-ga', 'Georgia'),
  entry('us-hi', 'Hawaii'),
  entry('us-id', 'Idaho'),
  entry('us-il', 'Illinois'),
  entry('us-in', 'Indiana'),
  entry('us-ia', 'Iowa'),
  entry('us-ks', 'Kansas'),
  entry('us-ky', 'Kentucky'),
  entry('us-la', 'Louisiana'),
  entry('us-me', 'Maine'),
  entry('us-md', 'Maryland'),
  entry('us-ma', 'Massachusetts'),
  entry('us-mi', 'Michigan'),
  entry('us-mn', 'Minnesota'),
  entry('us-ms', 'Mississippi'),
  entry('us-mo', 'Missouri'),
  entry('us-mt', 'Montana'),
  entry('us-ne', 'Nebraska'),
  entry('us-nv', 'Nevada'),
  entry('us-nh', 'New Hampshire'),
  entry('us-nj', 'New Jersey'),
  entry('us-nm', 'New Mexico'),
  entry('us-ny', 'New York'),
  entry('us-nc', 'North Carolina'),
  entry('us-nd', 'North Dakota'),
  entry('us-oh', 'Ohio'),
  entry('us-ok', 'Oklahoma'),
  entry('us-or', 'Oregon'),
  entry('us-pa', 'Pennsylvania'),
  entry('us-ri', 'Rhode Island'),
  entry('us-sc', 'South Carolina'),
  entry('us-sd', 'South Dakota'),
  entry('us-tn', 'Tennessee'),
  entry('us-tx', 'Texas'),
  entry('us-ut', 'Utah'),
  entry('us-vt', 'Vermont'),
  entry('us-va', 'Virginia'),
  entry('us-wa', 'Washington'),
  entry('us-wv', 'West Virginia'),
  entry('us-wi', 'Wisconsin'),
  entry('us-wy', 'Wyoming'),
];

/** Shown in the state picker as "coming soon". Empty: all states are listed in CATALOG. */
export const COMING_SOON: string[] = [];

/** Entries to show in a picker: those with a published manifest, or all if none could be fetched (offline). */
export function visibleEntries<T>(entries: CatalogEntry[], loaded: Record<string, T | null | undefined>): CatalogEntry[] {
  const known = entries.filter((c) => loaded[c.id]);
  return known.length > 0 ? known : entries;
}

/** Case- and accent-insensitive match of a state name against what the user typed. */
export function matchesState(name: string, query: string): boolean {
  const norm = (v: string) => v.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  return norm(name).includes(norm(query));
}
