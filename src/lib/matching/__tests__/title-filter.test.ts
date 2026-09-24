import { describe, expect, it } from 'vitest';
import { titleTerms } from '../score';

describe('titleTerms', () => {
  it('keeps every target title as a term', () => {
    expect(titleTerms(['Customer Success Manager', 'Program Manager'])).toEqual([
      'Customer Success Manager',
      'Program Manager',
    ]);
  });

  it('returns nothing when there are no target titles, so scoring falls back to recency', () => {
    expect(titleTerms([])).toEqual([]);
  });

  it('drops titles that clean down to nothing usable', () => {
    // A lone punctuation "title" leaves < 2 usable chars.
    expect(titleTerms(['!', '  ', '.'])).toEqual([]);
  });

  it('strips characters that could change an ILIKE pattern', () => {
    // % and _ are LIKE wildcards; commas and parens have no place in a title term.
    expect(titleTerms(['100% Remote_Manager, Customer Success (Remote)'])).toEqual([
      '100 Remote Manager Customer Success Remote',
    ]);
  });

  it('keeps ampersands and hyphens, which are legitimate in titles', () => {
    expect(titleTerms(['Research & Development', 'Full-Stack Engineer'])).toEqual([
      'Research & Development',
      'Full-Stack Engineer',
    ]);
  });

  it('collapses internal whitespace and trims', () => {
    expect(titleTerms(['  Customer   Success  '])).toEqual(['Customer Success']);
  });

  it('de-duplicates titles that clean to the same term', () => {
    expect(titleTerms(['Program Manager', 'Program Manager'])).toEqual(['Program Manager']);
    // Case differs, so both stay; the database match is case-insensitive either way.
    expect(titleTerms(['Customer Success', 'customer, success'])).toEqual(['Customer Success', 'customer success']);
  });
});
