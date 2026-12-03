import { describe, expect, it } from 'vitest';
import type { TFunction } from 'i18next';
import { dialable, sosMessage, STALE_FIX_MS } from './sos';
import { EMPTY_PROFILE } from './profile';

// Echoes the key and its values, so the test sees which sentence was chosen.
const t = ((key: string, o?: Record<string, unknown>) => (o ? `${key} ${JSON.stringify(o)}` : key)) as unknown as TFunction;

describe('sosMessage', () => {
  const at: [number, number] = [-76.61, 39.29];
  it('a fresh fix is sent as the current location', () => {
    const m = sosMessage(EMPTY_PROFILE, at, t, false, 1_000_000, 1_000_000 + 30_000);
    expect(m).toContain('sos.messageLocation {');
    expect(m).not.toContain('messageLocationOld');
  });
  it('an old fix is sent as "last known location (at HH:MM)", never as current', () => {
    const m = sosMessage(EMPTY_PROFILE, at, t, false, 1_000_000, 1_000_000 + STALE_FIX_MS + 1);
    expect(m).toContain('sos.messageLocationOld');
    expect(m).toContain('"lat":"39.29000"');
  });
});

describe('dialable', () => {
  it('cuts extensions instead of gluing them onto the number', () => {
    expect(dialable('410-555-1234 ext 22')).toBe('4105551234');
    expect(dialable('(410) 555-1234 x22')).toBe('4105551234');
    expect(dialable('+1 410 555 1234,22')).toBe('+14105551234');
  });
  it('keeps plain numbers and a single leading +', () => {
    expect(dialable('+1 (410) 555-1234')).toBe('+14105551234');
    expect(dialable('911')).toBe('911');
  });
});
