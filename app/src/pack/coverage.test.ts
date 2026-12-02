import { describe, expect, it } from 'vitest';
import { detectRegion, stateForZip } from './coverage';

const id = (t: string) => detectRegion(t)?.id ?? null;

describe('detectRegion', () => {
  it('reads ZIP codes', () => {
    expect(stateForZip('21201')).toBe('MD');
    expect(id('123 Main St 75001')).toBe('us-tx');
    expect(id('Something 20500')).toBe('us-dc');
  });
  it('reads state abbreviations after a comma or in capitals', () => {
    expect(id('500 Congress Ave, Austin, tx')).toBe('us-tx');
    expect(id('Main Street Austin TX')).toBe('us-tx');
    expect(id('12 Oak CT')).toBe(null); // court, not Connecticut
    expect(id('12 Oak Ct, Hartford, CT')).toBe('us-ct');
    expect(id('123 MAIN ST')).toBe(null);
  });
  it('reads state names but not street names', () => {
    expect(id('hospital texas')).toBe('us-tx');
    expect(id('Charleston West Virginia')).toBe('us-wv');
    expect(id('1600 Pennsylvania Ave')).toBe(null);
    expect(id('Georgia Avenue')).toBe(null);
    expect(id('Kansas City')).toBe(null);
    expect(id('Virginia Beach')).toBe('us-va');
    expect(id('New York City')).toBe('us-ny');
    expect(id('Washington')).toBe(null);
    expect(id('Seattle, Washington')).toBe('us-wa');
  });
  it('guesses weakly from big cities', () => {
    expect(detectRegion('houston')).toMatchObject({ id: 'us-tx', strong: false });
    expect(detectRegion('Boston St')).toBe(null);
    expect(detectRegion('main street')).toBe(null);
  });
});
