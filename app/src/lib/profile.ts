/** The user's emergency card, SOS contacts, home and settings (on-device only). */
import type { LonLat } from '../routing/geo';
import { loadJson, saveJson } from './storage';

export interface Contact {
  name: string;
  phone: string;
}

/** Emergency card fields, in display order. */
export const CARD_FIELDS = ['name', 'bloodType', 'allergies', 'medications', 'conditions', 'meetingPoint'] as const;
export type CardField = (typeof CARD_FIELDS)[number];

export interface Profile {
  name: string;
  bloodType: string;
  allergies: string;
  medications: string;
  conditions: string;
  meetingPoint: string;
  /** Up to 3 people who get the SOS text. */
  contacts: Contact[];
  home: { label: string; point: LonLat } | null;
  wifiOnly: boolean;
  /** Card fields anyone holding the phone may read (SOS screen, QR), even when locked. */
  publicFields: CardField[];
  /** Put the first SOS contact in the emergency QR (helps responders call family). */
  qrIncludesContact: boolean;
  /** Keep the screen on: whenever the app is open (like GPS apps) or only while navigating. */
  keepScreenOn: 'always' | 'navigating';
  /** Phone-lock protection (WebAuthn platform credential id, base64url), or null. */
  lock: { credentialId: string } | null;
}

export const EMPTY_PROFILE: Profile = {
  name: '', bloodType: '', allergies: '', medications: '', conditions: '', meetingPoint: '',
  contacts: [{ name: '', phone: '' }, { name: '', phone: '' }, { name: '', phone: '' }],
  home: null,
  wifiOnly: true,
  publicFields: ['name', 'bloodType', 'allergies', 'medications', 'conditions'],
  qrIncludesContact: true,
  keepScreenOn: 'always',
  lock: null,
};

export const loadProfile = (): Profile => loadJson('profile', EMPTY_PROFILE);
export const saveProfile = (p: Profile): void => saveJson('profile', p);
export const sosContacts = (p: Profile): Contact[] => p.contacts.filter((c) => c.phone.trim() !== '');

/** Public card lines ("Label: value"), as shown to responders and written into the QR. */
export function publicCardLines(p: Profile, label: (f: CardField) => string): string[] {
  return CARD_FIELDS.filter((f) => p.publicFields.includes(f) && p[f].trim()).map((f) => `${label(f)}: ${p[f].trim()}`);
}

/**
 * Plain text for the emergency QR. Any phone camera shows it with no internet and no app.
 * Only public fields (and optionally the first SOS contact) are included.
 */
export function emergencyQrText(p: Profile, label: (f: CardField) => string, title: string, contactLabel: string): string {
  const lines = [title, ...publicCardLines(p, label)];
  const ice = sosContacts(p)[0];
  if (p.qrIncludesContact && ice) lines.push(`${contactLabel}: ${[ice.name, ice.phone].filter(Boolean).join(' ')}`);
  return lines.join('\n');
}

/**
 * "Can't unlock" escape hatch: removes the lock AND everything it protected (contacts, home,
 * private card fields), so removing the lock never reveals private data.
 */
export function resetLockedProfile(p: Profile): Profile {
  const card = Object.fromEntries(CARD_FIELDS.map((f) => [f, p.publicFields.includes(f) ? p[f] : ''])) as Pick<Profile, CardField>;
  return { ...p, ...card, contacts: EMPTY_PROFILE.contacts, home: null, lock: null };
}
