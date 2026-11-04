import { describe, expect, it } from 'vitest';
import { parsePlaces, placeFit, type PlaceInput } from '../place';

const ALL_MODES = ['onsite', 'hybrid', 'remote'];

function fit(location: string | null, wanted: string[], over: Partial<PlaceInput> = {}) {
  return placeFit({ location, remoteMode: 'onsite', wanted, remoteModes: ALL_MODES, abroad: false, ...over });
}

describe('parsePlaces', () => {
  it('reads state names and abbreviations the same way', () => {
    expect(parsePlaces('San Francisco, California, USA')[0]).toMatchObject({ city: 'san francisco', state: 'CA' });
    expect(parsePlaces('San Francisco, CA')[0]).toMatchObject({ city: 'san francisco', state: 'CA' });
    expect(parsePlaces('Austin TX')[0]).toMatchObject({ city: 'austin', state: 'TX' });
  });

  it('splits postings that list several cities', () => {
    const places = parsePlaces('Boston, MA; New York, NY; San Francisco, CA');
    expect(places.map((p) => p.city)).toEqual(['boston', 'new york', 'san francisco']);
  });

  it('keeps the "us" at the end of a city name', () => {
    expect(parsePlaces('Columbus, OH')[0]).toMatchObject({ city: 'columbus', state: 'OH' });
  });

  it('reads metro names', () => {
    expect(parsePlaces('SF Bay Area')[0].metro).toBe('sf_bay');
    expect(parsePlaces('NYC')[0].metro).toBe('nyc');
  });

  it('reads "New York" alone as the city', () => {
    expect(parsePlaces('New York')[0]).toMatchObject({ city: 'new york', state: 'NY', metro: 'nyc' });
  });

  it('reads nothing from an empty location', () => {
    expect(parsePlaces(null)).toEqual([]);
    expect(parsePlaces('')).toEqual([]);
  });
});

describe('placeFit', () => {
  const sf = ['San Francisco, CA'];

  // The cases from the location review (claude/location-matching-review.md).
  it('matches San Francisco however the posting spells California', () => {
    expect(fit('San Francisco, California, USA', sf)).toBe('match');
    expect(fit('San Francisco', sf)).toBe('match');
  });

  it('puts Boston and New York outside San Francisco', () => {
    expect(fit('Boston, Massachusetts, USA', sf)).toBe('outside');
    expect(fit('Boston, Massachusetts, USA', sf, { remoteMode: 'hybrid' })).toBe('outside');
    expect(fit('New York, NY', sf, { remoteMode: null })).toBe('outside');
  });

  it('brings the metro area with a city', () => {
    expect(fit('Oakland, CA', sf)).toBe('match');
    expect(fit('San Jose, CA', sf)).toBe('match');
    expect(fit('South San Francisco, CA', sf)).toBe('match');
    expect(fit('SF Bay Area', sf, { remoteMode: 'hybrid' })).toBe('match');
    expect(fit('Brooklyn, NY', ['New York, NY'])).toBe('match');
    expect(fit('Arlington, VA', ['Washington, DC'])).toBe('match');
  });

  it('does not stretch a metro past its cities', () => {
    expect(fit('Sacramento, CA', sf)).toBe('outside');
    expect(fit('Los Angeles, CA', sf)).toBe('outside');
  });

  it('matches when any listed city is theirs', () => {
    expect(fit('Boston, MA; New York, NY; San Francisco, CA', sf)).toBe('match');
  });

  it('lets a state cover its cities, either way round', () => {
    expect(fit('Oakland, CA', ['California'])).toBe('match');
    expect(fit('California', ['Oakland, CA'])).toBe('match');
    expect(fit('Austin, TX', ['California'])).toBe('outside');
  });

  it('tells same named cities apart by state', () => {
    expect(fit('Portland, OR', ['Portland, ME'])).toBe('outside');
  });

  it('counts remote as a match only for someone who accepts remote work', () => {
    expect(fit('Remote, US', sf, { remoteMode: 'remote' })).toBe('match');
    expect(fit('Remote', sf, { remoteMode: 'remote', remoteModes: ['onsite'] })).toBe('outside');
    expect(fit('Remote', sf, { remoteMode: 'remote', remoteModes: [] })).toBe('match');
  });

  it('calls a location that names no place unclear', () => {
    expect(fit('United States', sf)).toBe('unclear');
    expect(fit('Multiple Locations', sf)).toBe('unclear');
    expect(fit(null, sf, { remoteMode: null })).toBe('unclear');
  });

  it('filters nothing when no place was chosen, or anywhere was', () => {
    expect(fit('Boston, MA', [])).toBe('any');
    expect(fit('Seattle, WA', ['Anywhere in the US'])).toBe('any');
    expect(fit('Seattle, WA', ['San Francisco, CA', 'Anywhere in the US'])).toBe('any');
  });

  it('puts another country outside', () => {
    expect(fit('London, United Kingdom', sf, { abroad: true })).toBe('outside');
  });
});
