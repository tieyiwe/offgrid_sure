import { describe, expect, it } from 'vitest';
import { EMPTY_PREP, readiness, readinessScore, waterGallons } from './prepState';
import { EMPTY_PROFILE } from './profile';

const base = {
  profile: EMPTY_PROFILE, prep: EMPTY_PREP, mapCovers: false, updateWaiting: false, locationOk: false, persisted: null, battery: null,
};

describe('Emergency Prep readiness', () => {
  it('counts only checks the browser can answer', () => {
    const s = readinessScore(readiness(base));
    expect(s.total).toBe(7); // storage + battery unknown here
    expect(s.done).toBe(1); // map data is not waiting for an update
  });

  it('is fully ready when everything is set', () => {
    const profile = { ...EMPTY_PROFILE, name: 'Ana', bloodType: 'O+', home: { label: 'Home', point: [-76.6, 39.3] as [number, number] },
      contacts: [{ name: 'Sam', phone: '+1 410 555 0100' }] };
    const prep = { ...EMPTY_PREP, readyRoutes: [{ kind: 'hospital' as const, name: 'H', point: [-76.6, 39.3] as [number, number], distance: 1000, duration: 120 }] };
    const s = readinessScore(readiness({ ...base, profile, prep, mapCovers: true, locationOk: true, persisted: true, battery: { level: 0.5, charging: true } }));
    expect(s).toEqual({ done: 9, total: 9 });
  });

  it('flags a low battery that is not charging', () => {
    const checks = readiness({ ...base, battery: { level: 0.4, charging: false } });
    expect(checks.find((c) => c.id === 'battery')).toMatchObject({ ok: false, unknown: false });
  });

  it('sizes water at one gallon per person per day', () => {
    expect(waterGallons(4)).toBe(12);
    expect(waterGallons(0)).toBe(3);
  });
});
