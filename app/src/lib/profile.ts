/** The user's emergency card, SOS contacts, home and settings (on-device only). */
import type { LonLat } from '../routing/geo';
import { loadJson, saveJson } from './storage';

export interface Contact {
  name: string;
  phone: string;
}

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
}

export const EMPTY_PROFILE: Profile = {
  name: '', bloodType: '', allergies: '', medications: '', conditions: '', meetingPoint: '',
  contacts: [{ name: '', phone: '' }, { name: '', phone: '' }, { name: '', phone: '' }],
  home: null,
  wifiOnly: true,
};

export const loadProfile = (): Profile => loadJson('profile', EMPTY_PROFILE);
export const saveProfile = (p: Profile): void => saveJson('profile', p);
export const sosContacts = (p: Profile): Contact[] => p.contacts.filter((c) => c.phone.trim() !== '');
