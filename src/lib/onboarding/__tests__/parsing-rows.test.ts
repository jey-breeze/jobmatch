import { describe, expect, it } from 'vitest';
import { EMPTY_RESUME_SIGNAL, type ResumeSignal } from '@/lib/types';
import { foundRows, parsingHeadline } from '../parsing-rows';

function signal(overrides: Partial<ResumeSignal> = {}): ResumeSignal {
  return { ...EMPTY_RESUME_SIGNAL, ...overrides };
}

describe('foundRows', () => {
  it('builds the full set from a rich résumé', () => {
    const rows = foundRows(
      signal({
        years_experience: 8,
        industries: ['Healthcare', 'Software'],
        titles: ['Senior Product Designer', 'Staff Product Designer'],
        location: 'Denver, CO',
        skills: ['Figma', 'Research', 'Prototyping'],
      }),
    );

    expect(rows).toEqual([
      { value: '8 years · Healthcare', provenance: 'from experience' },
      {
        value: 'Senior Product Designer → Staff Product Designer',
        provenance: 'from titles',
      },
      { value: 'Healthcare & Software', provenance: 'from employers' },
      { value: 'Denver, CO', provenance: 'from your header' },
      { value: '3 skills', provenance: 'from skills' },
    ]);
  });

  it('drops rows with nothing behind them rather than showing them empty', () => {
    // The screen's promise is "here is what we read" — a blank row would be a
    // claim we cannot support.
    expect(foundRows(signal())).toEqual([]);
  });

  it('falls back to seniority when no titles were read', () => {
    const rows = foundRows(signal({ seniority: 'staff' }));
    expect(rows).toEqual([{ value: 'Staff level', provenance: 'from titles' }]);
  });

  it('does not show a seniority row when titles already cover it', () => {
    const rows = foundRows(signal({ seniority: 'senior', titles: ['Product Designer'] }));
    expect(rows).toEqual([{ value: 'Product Designer', provenance: 'from titles' }]);
  });

  it('states years alone when no industry was read', () => {
    expect(foundRows(signal({ years_experience: 5 }))[0]).toEqual({
      value: '5 years of experience',
      provenance: 'from experience',
    });
  });

  it('singularises a lone skill', () => {
    expect(foundRows(signal({ skills: ['Figma'] }))[0].value).toBe('1 skill');
  });
});

describe('parsingHeadline', () => {
  it('spells the year count', () => {
    expect(parsingHeadline(8)).toBe('Eight years of work, being turned into a search.');
  });

  it('singularises one year', () => {
    expect(parsingHeadline(1)).toBe('One year of work, being turned into a search.');
  });

  it('uses digits past the spelled-out range', () => {
    expect(parsingHeadline(24)).toBe('24 years of work, being turned into a search.');
  });

  it('drops the count entirely rather than guessing one', () => {
    expect(parsingHeadline(null)).toBe('Your experience, being turned into a search.');
    expect(parsingHeadline(0)).toBe('Your experience, being turned into a search.');
  });
});
