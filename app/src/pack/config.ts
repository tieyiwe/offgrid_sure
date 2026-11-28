/**
 * Region catalog. Phase 1-2: packs built locally and served by the dev/demo server at
 * /packs/<id>/. Phase 3 replaces this list with catalog.json from the Replit server + CDN.
 */
export interface CatalogEntry {
  id: string;
  name: string;
  baseUrl: string;
}

/** Regions that can be downloaded today. */
export const CATALOG: CatalogEntry[] = [{ id: 'us-md', name: 'Maryland', baseUrl: '/packs/us-md/' }];

/** Shown in the state picker as "coming soon" until their packs are built. */
export const COMING_SOON = [
  'Alabama', 'Alaska', 'Arizona', 'Arkansas', 'California', 'Colorado', 'Connecticut', 'Delaware', 'District of Columbia',
  'Florida', 'Georgia', 'Hawaii', 'Idaho', 'Illinois', 'Indiana', 'Iowa', 'Kansas', 'Kentucky', 'Louisiana', 'Maine',
  'Massachusetts', 'Michigan', 'Minnesota', 'Mississippi', 'Missouri', 'Montana', 'Nebraska', 'Nevada', 'New Hampshire',
  'New Jersey', 'New Mexico', 'New York', 'North Carolina', 'North Dakota', 'Ohio', 'Oklahoma', 'Oregon', 'Pennsylvania',
  'Rhode Island', 'South Carolina', 'South Dakota', 'Tennessee', 'Texas', 'Utah', 'Vermont', 'Virginia', 'Washington',
  'West Virginia', 'Wisconsin', 'Wyoming',
];
