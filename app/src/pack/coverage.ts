/**
 * Works out, fully offline, which state a search is about, so we can tell people kindly when
 * they are looking for an address on a map they haven't downloaded yet.
 *
 * Signals, strongest first:
 *  - a ZIP code ("21201") -> its state, from the USPS 3-digit prefix ranges
 *  - a state abbreviation after a comma or in capitals ("Austin, tx", "Austin TX")
 *  - a state name that isn't part of a street name ("Texas", but not "Texas Ave")
 *  - a big, unambiguous city name ("Houston") - weak: only used when the search found nothing
 */
import { CATALOG } from './config';

export interface DetectedRegion {
  id: string;
  name: string;
  /** Strong = ZIP/state named outright; weak = guessed from a city name. */
  strong: boolean;
}

const ABBR: Record<string, string> = {
  AL: 'us-al', AK: 'us-ak', AZ: 'us-az', AR: 'us-ar', CA: 'us-ca', CO: 'us-co', CT: 'us-ct', DE: 'us-de',
  DC: 'us-dc', FL: 'us-fl', GA: 'us-ga', HI: 'us-hi', ID: 'us-id', IL: 'us-il', IN: 'us-in', IA: 'us-ia',
  KS: 'us-ks', KY: 'us-ky', LA: 'us-la', ME: 'us-me', MD: 'us-md', MA: 'us-ma', MI: 'us-mi', MN: 'us-mn',
  MS: 'us-ms', MO: 'us-mo', MT: 'us-mt', NE: 'us-ne', NV: 'us-nv', NH: 'us-nh', NJ: 'us-nj', NM: 'us-nm',
  NY: 'us-ny', NC: 'us-nc', ND: 'us-nd', OH: 'us-oh', OK: 'us-ok', OR: 'us-or', PA: 'us-pa', RI: 'us-ri',
  SC: 'us-sc', SD: 'us-sd', TN: 'us-tn', TX: 'us-tx', UT: 'us-ut', VT: 'us-vt', VA: 'us-va', WA: 'us-wa',
  WV: 'us-wv', WI: 'us-wi', WY: 'us-wy',
};

/** Abbreviations that are also words or street types; trusted only after a comma. */
const AMBIGUOUS = new Set(['CT', 'IN', 'OR', 'ME', 'OK', 'HI', 'DE', 'LA', 'MA', 'PA', 'AL', 'ID']);

/** USPS ZIP prefix ranges (first 3 digits, inclusive) -> state abbreviation. */
const ZIP_RANGES: [number, number, string][] = [
  [10, 27, 'MA'], [28, 29, 'RI'], [30, 38, 'NH'], [39, 49, 'ME'], [50, 54, 'VT'], [55, 55, 'MA'],
  [56, 59, 'VT'], [60, 69, 'CT'], [70, 89, 'NJ'], [100, 149, 'NY'], [150, 196, 'PA'], [197, 199, 'DE'],
  [200, 200, 'DC'], [201, 201, 'VA'], [202, 205, 'DC'], [206, 219, 'MD'], [220, 246, 'VA'], [247, 268, 'WV'],
  [270, 289, 'NC'], [290, 299, 'SC'], [300, 319, 'GA'], [320, 349, 'FL'], [350, 369, 'AL'], [370, 385, 'TN'],
  [386, 397, 'MS'], [398, 399, 'GA'], [400, 427, 'KY'], [430, 459, 'OH'], [460, 479, 'IN'], [480, 499, 'MI'],
  [500, 528, 'IA'], [530, 549, 'WI'], [550, 567, 'MN'], [569, 569, 'DC'], [570, 577, 'SD'], [580, 588, 'ND'],
  [590, 599, 'MT'], [600, 629, 'IL'], [630, 658, 'MO'], [660, 679, 'KS'], [680, 693, 'NE'], [700, 714, 'LA'],
  [716, 729, 'AR'], [730, 732, 'OK'], [733, 733, 'TX'], [734, 749, 'OK'], [750, 799, 'TX'], [800, 816, 'CO'],
  [820, 831, 'WY'], [832, 838, 'ID'], [840, 847, 'UT'], [850, 865, 'AZ'], [870, 884, 'NM'], [885, 885, 'TX'],
  [889, 898, 'NV'], [900, 961, 'CA'], [967, 968, 'HI'], [970, 979, 'OR'], [980, 994, 'WA'], [995, 999, 'AK'],
];

/** Large cities whose name means one state (no "Portland", "Springfield", "Kansas City"). */
const CITIES: Record<string, string> = {
  'new york city': 'NY', manhattan: 'NY', brooklyn: 'NY', 'los angeles': 'CA', 'san francisco': 'CA',
  'san diego': 'CA', 'san jose': 'CA', sacramento: 'CA', oakland: 'CA', chicago: 'IL', houston: 'TX',
  dallas: 'TX', austin: 'TX', 'san antonio': 'TX', 'fort worth': 'TX', 'el paso': 'TX', phoenix: 'AZ',
  tucson: 'AZ', philadelphia: 'PA', pittsburgh: 'PA', seattle: 'WA', spokane: 'WA', denver: 'CO',
  'las vegas': 'NV', reno: 'NV', miami: 'FL', orlando: 'FL', tampa: 'FL', jacksonville: 'FL', atlanta: 'GA',
  boston: 'MA', detroit: 'MI', minneapolis: 'MN', milwaukee: 'WI', 'new orleans': 'LA', nashville: 'TN',
  memphis: 'TN', louisville: 'KY', indianapolis: 'IN', columbus: 'OH', cleveland: 'OH', cincinnati: 'OH',
  baltimore: 'MD', 'salt lake city': 'UT', albuquerque: 'NM', 'oklahoma city': 'OK', tulsa: 'OK',
  omaha: 'NE', 'des moines': 'IA', charlotte: 'NC', raleigh: 'NC', honolulu: 'HI', anchorage: 'AK',
  boise: 'ID', 'st. louis': 'MO', 'st louis': 'MO', 'virginia beach': 'VA', richmond: 'VA',
};

/** Words that make a state name part of a street ("Pennsylvania Ave", "Georgia Avenue"). */
const STREET_WORDS = /^(ave|avenue|st|street|rd|road|blvd|boulevard|dr|drive|way|pl|place|ln|lane|ct|court|pike|hwy|highway|pkwy|parkway|ter|terrace|cir|circle|sq|square|tpke|turnpike)\b/;

const norm = (v: string) => v.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const byId = (id: string) => CATALOG.find((c) => c.id === id);

function result(id: string | undefined, strong: boolean): DetectedRegion | null {
  const c = id ? byId(id) : undefined;
  return c ? { id: c.id, name: c.name, strong } : null;
}

export function stateForZip(zip: string): string | undefined {
  const p = Number(zip.slice(0, 3));
  return ZIP_RANGES.find(([a, b]) => p >= a && p <= b)?.[2];
}

/** The state a search names, or null when it doesn't name one. */
export function detectRegion(text: string): DetectedRegion | null {
  const zip = /\b(\d{5})(?:-\d{4})?\b/.exec(text);
  if (zip) {
    const ab = stateForZip(zip[1]);
    if (ab) return result(ABBR[ab], true);
  }

  // "…, tx" (any case after a comma) or "TX" written in capitals. In capitals we skip the ones
  // that are also words or street abbreviations ("Oak CT", "IN", "OR"), and text typed all in caps.
  const allCaps = text === text.toUpperCase();
  const abbr = /,\s*([A-Za-z]{2})\b|\b([A-Z]{2})\b/g;
  for (let m = abbr.exec(text); m; m = abbr.exec(text)) {
    if (m[2] && (allCaps || AMBIGUOUS.has(m[2]))) continue;
    const ab = (m[1] ?? m[2]).toUpperCase();
    if (ABBR[ab]) return result(ABBR[ab], true);
  }

  const low = norm(text);
  // Longest names first, so "West Virginia" wins over "Virginia".
  const states = [...CATALOG].sort((a, b) => b.name.length - a.name.length);
  for (const c of states) {
    const name = norm(c.name);
    const re = new RegExp(`(^|[^a-z])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![a-z])`, 'g');
    for (let m = re.exec(low); m; m = re.exec(low)) {
      const after = low.slice(m.index + m[0].length).trimStart();
      if (STREET_WORDS.test(after)) continue; // "Georgia Ave", "Virginia St"
      if (c.id === 'us-ks' && /^city\b/.test(after)) continue; // Kansas City is in MO and KS
      // Plain "Washington" is usually D.C. or a street; "Washington State" isn't.
      if (c.id === 'us-wa' && !/^state\b/.test(after) && !/,\s*washington\s*$/.test(low)) continue;
      return result(c.id, true);
    }
  }

  for (const [city, ab] of Object.entries(CITIES)) {
    if (new RegExp(`(^|[^a-z])${city.replace('.', '\\.')}(?![a-z])`).test(low)) {
      const after = low.slice(low.indexOf(city) + city.length).trimStart();
      if (!STREET_WORDS.test(after) && !/^(st|street|ave|rd)\b/.test(after)) return result(ABBR[ab], false);
    }
  }
  return null;
}
