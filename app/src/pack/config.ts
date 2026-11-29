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

/** Regions that can be downloaded today (Mid-Atlantic launch). */
export const CATALOG: CatalogEntry[] = [
  entry('us-md', 'Maryland'),
  entry('us-dc', 'District of Columbia'),
  entry('us-va', 'Virginia'),
  entry('us-de', 'Delaware'),
  entry('us-pa', 'Pennsylvania'),
];

/** Shown in the state picker as "coming soon" until their packs are built. */
export const COMING_SOON = [
  'Alabama', 'Alaska', 'Arizona', 'Arkansas', 'California', 'Colorado', 'Connecticut', 'Florida', 'Georgia', 'Hawaii', 'Idaho', 'Illinois', 'Indiana', 'Iowa', 'Kansas', 'Kentucky', 'Louisiana', 'Maine',
  'Massachusetts', 'Michigan', 'Minnesota', 'Mississippi', 'Missouri', 'Montana', 'Nebraska', 'Nevada', 'New Hampshire',
  'New Jersey', 'New Mexico', 'New York', 'North Carolina', 'North Dakota', 'Ohio', 'Oklahoma', 'Oregon', 'Rhode Island', 'South Carolina', 'South Dakota', 'Tennessee', 'Texas', 'Utah', 'Vermont', 'Washington',
  'West Virginia', 'Wisconsin', 'Wyoming',
];
