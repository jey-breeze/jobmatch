import { describe, expect, it } from 'vitest';
import { matchOptions, nextHighlight, type ComboOption } from '../combobox';

const options: ComboOption[] = [
  { value: 'operations', label: 'operations' },
  { value: 'program_management', label: 'program management' },
  { value: 'project_management', label: 'project management' },
  { value: 'supply_chain', label: 'supply chain' },
  { value: 'finance', label: 'finance' },
  { value: 'people', label: 'people / HR' },
];

describe('matchOptions', () => {
  it('returns everything unused for an empty query', () => {
    expect(matchOptions(options, '', ['finance'])).toHaveLength(5);
  });

  it('excludes fields already in use', () => {
    expect(matchOptions(options, 'fin', ['finance'])).toEqual([]);
  });

  // "operations" starts with it; "people" only contains it (pe-op-le).
  it('ranks a label prefix above a match inside a word', () => {
    expect(matchOptions(options, 'op', []).map((o) => o.value)).toEqual([
      'operations',
      'people',
    ]);
  });

  it('ranks a word prefix above a mid-word match', () => {
    const ranked = matchOptions(options, 'man', []).map((o) => o.value);
    expect(ranked).toEqual(['program_management', 'project_management']);
  });

  it('matches after a slash, so "hr" finds "people / HR"', () => {
    expect(matchOptions(options, 'hr', []).map((o) => o.value)).toEqual(['people']);
  });

  it('ignores case and surrounding whitespace', () => {
    expect(matchOptions(options, '  SUPPLY ', []).map((o) => o.value)).toEqual(['supply_chain']);
  });

  it('returns nothing for a query that matches no field', () => {
    // The vocabulary is closed: both the résumé parser and the job reader must
    // name an area with the same word or the two never meet. A field the user
    // invented could not match any posting, so there is nothing to offer.
    expect(matchOptions(options, 'underwater basketry', [])).toEqual([]);
  });
});

describe('nextHighlight', () => {
  it('enters the list at either end depending on direction', () => {
    expect(nextHighlight(-1, 4, 1)).toBe(0);
    expect(nextHighlight(-1, 4, -1)).toBe(3);
  });

  it('wraps at both ends', () => {
    expect(nextHighlight(3, 4, 1)).toBe(0);
    expect(nextHighlight(0, 4, -1)).toBe(3);
  });

  it('has nowhere to go in an empty list', () => {
    expect(nextHighlight(-1, 0, 1)).toBe(-1);
  });
});
