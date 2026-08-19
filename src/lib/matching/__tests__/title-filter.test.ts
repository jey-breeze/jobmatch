import { describe, expect, it } from 'vitest';
import { buildTitleFilter } from '../score';

describe('buildTitleFilter', () => {
  it('builds an ilike OR filter across every target title', () => {
    const filter = buildTitleFilter(['Customer Success Manager', 'Program Manager']);
    expect(filter).toBe(
      'title.ilike.*Customer Success Manager*,title.ilike.*Program Manager*',
    );
  });

  it('returns null when there are no target titles, so the caller falls back to recency', () => {
    expect(buildTitleFilter([])).toBeNull();
  });

  it('returns null when every title sanitizes away to nothing usable', () => {
    // A lone punctuation "title" leaves < 2 usable chars.
    expect(buildTitleFilter(['!', '  ', '.'])).toBeNull();
  });

  it('neutralizes PostgREST or()-breaking characters in user-entered titles', () => {
    // Commas and parens are the or() delimiters — a raw title containing them
    // would silently break (or inject into) the filter. They must be gone.
    const filter = buildTitleFilter(['Manager, Customer Success (Remote)']);
    expect(filter).toBe('title.ilike.*Manager Customer Success Remote*');
    expect(filter).not.toContain('(');
    expect(filter).not.toContain(')');
    // the only commas left are the ones this function itself uses as separators
    expect(filter?.match(/,/g) ?? []).toHaveLength(0);
  });

  it('keeps ampersands and hyphens, which are legitimate in titles', () => {
    expect(buildTitleFilter(['Research & Development', 'Full-Stack Engineer'])).toBe(
      'title.ilike.*Research & Development*,title.ilike.*Full-Stack Engineer*',
    );
  });

  it('collapses internal whitespace and trims', () => {
    expect(buildTitleFilter(['  Customer   Success  '])).toBe('title.ilike.*Customer Success*');
  });

  it('de-duplicates titles that reduce to the same pattern', () => {
    expect(buildTitleFilter(['Customer Success', 'customer, success'])).toBe(
      'title.ilike.*Customer Success*,title.ilike.*customer success*',
    );
    // Exact duplicates collapse to one.
    expect(buildTitleFilter(['Program Manager', 'Program Manager'])).toBe(
      'title.ilike.*Program Manager*',
    );
  });
});
