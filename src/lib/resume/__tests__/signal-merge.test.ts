import { describe, expect, it } from 'vitest';
import { EMPTY_RESUME_SIGNAL } from '@/lib/types';
import {
  EDITABLE_FIELDS,
  mergeSignal,
  overriddenFields,
  provenanceFor,
  readOverrides,
  validateOverrides,
} from '../signal-merge';

const parsed = {
  ...EMPTY_RESUME_SIGNAL,
  years_experience: 7,
  experience_areas: [
    { area: 'finance', years: 3 },
    { area: 'supply_chain', years: 2 },
  ],
  education_level: 'bachelors' as const,
  skills: ['SQL', 'Forecasting'],
};

describe('mergeSignal', () => {
  it('lets a correction win over the parse', () => {
    expect(mergeSignal(parsed, { years_experience: 6 }).years_experience).toBe(6);
  });

  it('leaves untouched fields as parsed', () => {
    const merged = mergeSignal(parsed, { years_experience: 6 });
    expect(merged.education_level).toBe('bachelors');
    expect(merged.skills).toEqual(['SQL', 'Forecasting']);
  });

  // Clearing a field is a real correction — "we read Denver, I have no
  // location on my résumé" must be expressible.
  it('treats an explicit null as a correction, not as absent', () => {
    expect(mergeSignal({ ...parsed, location: 'Denver, CO' }, { location: null }).location).toBeNull();
  });

  it('survives having no parse at all', () => {
    expect(mergeSignal(null, null)).toEqual(EMPTY_RESUME_SIGNAL);
  });

  it('reports which fields the user changed', () => {
    expect(overriddenFields({ years_experience: 6, skills: [] })).toEqual(
      new Set(['years_experience', 'skills']),
    );
  });
});

describe('validateOverrides', () => {
  it('accepts a sane correction', () => {
    expect(validateOverrides({ years_experience: 6 }).ok).toBe(true);
  });

  it('rejects an impossible career length', () => {
    expect(validateOverrides({ years_experience: -1 }).errors.years_experience).toBeDefined();
    expect(validateOverrides({ years_experience: 99 }).errors.years_experience).toBeDefined();
  });

  // Deliberately allowed. The overshoot is surfaced in the form's group
  // header in amber and left there: the validator refusing it would block a
  // save for somebody who is halfway through redistributing their years.
  it('allows areas summing past the career total', () => {
    const result = validateOverrides({
      years_experience: 5,
      experience_areas: [
        { area: 'finance', years: 4 },
        { area: 'operations', years: 4 },
      ],
    });
    expect(result.ok).toBe(true);
  });

  it('allows areas that sum to exactly the total', () => {
    expect(
      validateOverrides({
        years_experience: 5,
        experience_areas: [
          { area: 'finance', years: 3 },
          { area: 'operations', years: 2 },
        ],
      }).ok,
    ).toBe(true);
  });

  it('requires areas from the shared vocabulary', () => {
    // Free text here would never meet a posting that says "finance".
    expect(
      validateOverrides({ experience_areas: [{ area: 'Finance & Ops', years: 2 }] }).errors
        .experience_areas,
    ).toBeDefined();
  });

  it('rejects the same area twice', () => {
    expect(
      validateOverrides({
        experience_areas: [
          { area: 'finance', years: 2 },
          { area: 'finance', years: 1 },
        ],
      }).errors.experience_areas,
    ).toContain('once');
  });

  it('holds the skills cap the matcher assumes', () => {
    const sixteen = Array.from({ length: 16 }, (_, i) => `skill ${i}`);
    expect(validateOverrides({ skills: sixteen }).errors.skills).toBeDefined();
    expect(validateOverrides({ skills: sixteen.slice(0, 15) }).ok).toBe(true);
  });
});

describe('provenanceFor', () => {
  it('names the source when a field is filled', () => {
    expect(provenanceFor('years_experience', 7)).toBe('Totalled from your dated roles');
    expect(provenanceFor('location', 'Denver, CO')).toBe('From your résumé header');
  });

  it('says what is missing when a field is empty', () => {
    expect(provenanceFor('location', null)).toBe('No location found');
    expect(provenanceFor('experience_areas', [])).toBe('No fields found');
    expect(provenanceFor('skills', [])).toBe('No skills found');
  });

  // These sit under every row, so length is a design constraint, not taste.
  // The explanation that used to live here moved to the card intro.
  it('stays short enough to read as a label', () => {
    for (const field of EDITABLE_FIELDS) {
      expect(provenanceFor(field, null).length).toBeLessThanOrEqual(32);
      expect(provenanceFor(field, 'set').length).toBeLessThanOrEqual(32);
    }
  });
});

describe('readOverrides', () => {
  it('returns nothing for a value that is not an object', () => {
    expect(readOverrides(null)).toEqual({});
    expect(readOverrides('finance')).toEqual({});
    expect(readOverrides([{ years_experience: 4 }])).toEqual({});
  });

  it('keeps an explicit null, which means "the parse was wrong to fill this"', () => {
    expect(readOverrides({ location: null })).toEqual({ location: null });
    expect(readOverrides({ years_experience: null })).toEqual({ years_experience: null });
  });

  it('drops values of the wrong type rather than passing them to the matcher', () => {
    expect(readOverrides({ years_experience: '7' })).toEqual({});
    expect(readOverrides({ titles: ['Analyst', 42, null] })).toEqual({ titles: ['Analyst'] });
    expect(readOverrides({ experience_areas: [{ area: 'finance' }, { area: 'data', years: 2 }] }))
      .toEqual({ experience_areas: [{ area: 'data', years: 2 }] });
  });

  it('drops a level that is no longer in the vocabulary', () => {
    expect(readOverrides({ seniority: 'grandmaster', education_level: 'bootcamp' })).toEqual({});
    expect(readOverrides({ seniority: 'staff' })).toEqual({ seniority: 'staff' });
  });

  it('ignores keys that are not editable fields', () => {
    expect(readOverrides({ id: 'someone-else', remote_modes: ['remote'] })).toEqual({});
  });
});

describe('validateOverrides and the sum rule', () => {
  it('does not block a save when the areas exceed the total', () => {
    // Mid-edit is the normal way to reach this: raise one field before
    // lowering another. The form shows an amber note in the group header; the
    // validator has no opinion, because refusing the save would punish
    // somebody for the order they typed in.
    const result = validateOverrides({ experience_areas: [{ area: 'finance', years: 9 }] });
    expect(result.ok).toBe(true);
    expect(result.errors.experience_areas).toBeUndefined();
  });

  it('still rejects an area the vocabulary does not contain', () => {
    // Dropping the sum rule does not drop the rules that keep the data
    // matchable: an invented field could never match a posting.
    const result = validateOverrides({
      experience_areas: [{ area: 'underwater_basketry', years: 2 }],
    });
    expect(result.ok).toBe(false);
    expect(result.errors.experience_areas).toContain('list');
  });
});
