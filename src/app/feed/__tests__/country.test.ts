import { describe, expect, it } from 'vitest';
import { parseCountry } from '../country';

describe('parseCountry', () => {
  it('matches an explicit country name', () => {
    expect(parseCountry('London, England, United Kingdom')).toBe('United Kingdom');
    expect(parseCountry('Toronto, ON, Canada')).toBe('Canada');
    expect(parseCountry('United States, Remote')).toBe('United States');
    expect(parseCountry('Berlin, Germany')).toBe('Germany');
  });

  it('resolves a US location with no country word via state name', () => {
    expect(parseCountry('Austin, Texas')).toBe('United States');
    expect(parseCountry('Illinois')).toBe('United States');
  });

  it('resolves a US location via uppercase state abbreviation', () => {
    expect(parseCountry('Chicago, IL')).toBe('United States');
    expect(parseCountry('New York, NY')).toBe('United States');
  });

  it('does not treat a lowercase 2-letter word as a state abbreviation', () => {
    // "in" is real English text here, not the Indiana abbreviation.
    expect(parseCountry('Remote, work in office sometimes')).toBeNull();
  });

  it('resolves a Canadian province abbreviation with no country word', () => {
    expect(parseCountry('Vancouver, BC')).toBe('Canada');
  });

  it('handles hyphen/slash-joined location formats', () => {
    // "Remote-United-States" would otherwise miss the "united states" match,
    // since the word-boundary regex expects a space between the words.
    expect(parseCountry('Remote-United-States')).toBe('United States');
    expect(parseCountry('Milwaukie, OR/ Seattle, WA')).toBe('United States');
  });

  it('prefers United States over the "Georgia" country/state ambiguity', () => {
    // Overwhelmingly the state, not the country, in real job-board data.
    expect(parseCountry('Atlanta, GA')).toBe('United States');
  });

  it('returns null for bare "Remote" with no location info', () => {
    expect(parseCountry('Remote')).toBeNull();
  });

  it('returns null for empty/missing input', () => {
    expect(parseCountry('')).toBeNull();
    expect(parseCountry(null)).toBeNull();
    expect(parseCountry(undefined)).toBeNull();
  });

  it('returns null for an unrecognized location with no country signal', () => {
    expect(parseCountry('Somewhere Unknown')).toBeNull();
  });
});
