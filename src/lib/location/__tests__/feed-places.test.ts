import { describe, expect, it } from 'vitest';
import { hiddenByPlace, jobPlaceFit, placePrefs, samePlaces } from '../feed-places';

describe('placePrefs', () => {
  it('takes the country from the first location that names one, then the resume', () => {
    expect(placePrefs(['Austin, TX', 'Toronto, Canada'], [], null).country).not.toBeNull();
    expect(placePrefs([], [], null).country).toBeNull();
    expect(placePrefs(null, null).locations).toEqual([]);
  });
});

describe('jobPlaceFit', () => {
  const prefs = placePrefs(['San Francisco, CA'], ['onsite', 'hybrid', 'remote']);

  it('reads jobs the way the score does', () => {
    expect(jobPlaceFit({ location: 'Oakland, CA', remote_mode: 'onsite' }, prefs)).toBe('match');
    expect(jobPlaceFit({ location: 'Boston, MA', remote_mode: 'hybrid' }, prefs)).toBe('outside');
    expect(jobPlaceFit({ location: 'Remote', remote_mode: 'remote' }, prefs)).toBe('match');
    expect(jobPlaceFit({ location: null, remote_mode: null }, prefs)).toBe('unclear');
  });
});

describe('hiddenByPlace', () => {
  it('hides only inbox jobs somewhere else, and only by default', () => {
    expect(hiddenByPlace('pending', 'outside', false)).toBe(true);
    expect(hiddenByPlace('pending', 'outside', true)).toBe(false);
    expect(hiddenByPlace('save', 'outside', false)).toBe(false);
    expect(hiddenByPlace('applied', 'outside', false)).toBe(false);
    expect(hiddenByPlace('pending', 'unclear', false)).toBe(false);
    expect(hiddenByPlace('pending', 'any', false)).toBe(false);
  });
});

describe('samePlaces', () => {
  const a = { locations: ['San Francisco, CA', 'Oakland, CA'], remote_modes: ['hybrid'] };
  it('ignores order and case', () => {
    expect(samePlaces(a, { locations: ['oakland, ca', 'San Francisco, CA'], remote_modes: ['hybrid'] })).toBe(true);
  });
  it('sees a new place or work mode', () => {
    expect(samePlaces(a, { ...a, locations: ['Boston, MA'] })).toBe(false);
    expect(samePlaces(a, { ...a, remote_modes: ['hybrid', 'remote'] })).toBe(false);
  });
  it('treats an unknown before as changed', () => {
    expect(samePlaces(null, a)).toBe(false);
  });
});
