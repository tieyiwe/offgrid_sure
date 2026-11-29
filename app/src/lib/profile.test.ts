import { describe, expect, it } from 'vitest';
import { EMPTY_PROFILE, emergencyQrText, type Profile, resetLockedProfile } from './profile';

const p: Profile = {
  ...EMPTY_PROFILE,
  name: 'Sam Rivera', bloodType: 'O+', allergies: 'Penicillin', medications: '', conditions: 'Asthma',
  meetingPoint: 'Lincoln Elementary',
  contacts: [{ name: 'Jordan', phone: '410 555 0100' }, { name: '', phone: '' }, { name: '', phone: '' }],
  home: { label: 'Home', point: [-76.6, 39.3] },
  publicFields: ['name', 'bloodType', 'allergies', 'conditions'],
  lock: { credentialId: 'abc' },
};
const label = (f: string) => ({ name: 'Name', bloodType: 'Blood type', allergies: 'Allergies', conditions: 'Conditions' })[f] ?? f;

describe('emergency QR text', () => {
  it('holds only public fields plus the first contact, as plain text', () => {
    expect(emergencyQrText(p, label, 'EMERGENCY INFO', 'Emergency contact')).toBe(
      'EMERGENCY INFO\nName: Sam Rivera\nBlood type: O+\nAllergies: Penicillin\nConditions: Asthma\nEmergency contact: Jordan 410 555 0100',
    );
  });
  it('leaves the contact out when asked', () => {
    expect(emergencyQrText({ ...p, qrIncludesContact: false }, label, 'T', 'C')).not.toContain('Jordan');
  });
});

describe("can't-unlock reset", () => {
  it('removes the lock and everything it protected, keeping public fields', () => {
    const r = resetLockedProfile(p);
    expect(r.lock).toBeNull();
    expect(r.home).toBeNull();
    expect(r.contacts.every((c) => !c.phone)).toBe(true);
    expect(r.meetingPoint).toBe(''); // private field wiped
    expect(r.bloodType).toBe('O+'); // public field kept
  });
});
