import { describe, expect, it } from 'vitest';
import { areaFromTitle, yearsToward } from '../experience-areas';

describe('areaFromTitle', () => {
  it('names the field when the title states it plainly', () => {
    expect(areaFromTitle('Senior Supply Chain Specialist')).toBe('supply_chain');
    expect(areaFromTitle('Financial Analyst')).toBe('finance');
    expect(areaFromTitle('Staff Software Engineer')).toBe('software_engineering');
    expect(areaFromTitle('Registered Nurse')).toBe('healthcare');
  });

  it('refuses to guess when a title names two fields', () => {
    // Guessing either would be wrong half the time, and null falls back to
    // the unscoped comparison — the status quo, never worse.
    expect(areaFromTitle('Sales Operations Analyst')).toBeNull();
    expect(areaFromTitle('Marketing Operations Manager')).toBeNull();
  });

  it('returns null for a title that names no field', () => {
    expect(areaFromTitle('Senior Specialist')).toBeNull();
    expect(areaFromTitle('Coordinator II')).toBeNull();
  });

  it('matches whole words only', () => {
    // "iterator" contains "it"; a word-boundary miss here would classify
    // half the index as IT.
    expect(areaFromTitle('Iterator Product Designer')).toBe('design');
  });
});

describe('yearsToward', () => {
  const areas = [
    { area: 'accounting', years: 3 },
    { area: 'supply_chain', years: 2 },
  ];

  it('answers with the direct area when present', () => {
    expect(yearsToward(areas, 5, 'supply_chain')).toEqual({ years: 2, exact: true });
  });

  it('answers with an adjacent area, marked inexact', () => {
    expect(yearsToward(areas, 5, 'finance')).toEqual({ years: 3, exact: false });
  });

  it('distinguishes evidence of absence from missing evidence', () => {
    // The split exists and healthcare is not in it: zero, stated exactly.
    expect(yearsToward(areas, 5, 'healthcare')).toEqual({ years: 0, exact: true });
    // No split at all: cannot answer.
    expect(yearsToward([], 5, 'healthcare')).toBeNull();
    expect(yearsToward(null, 5, 'healthcare')).toBeNull();
  });

  it('uses the career total when no area is asked', () => {
    expect(yearsToward(areas, 5, null)).toEqual({ years: 5, exact: true });
    expect(yearsToward(areas, null, null)).toBeNull();
  });
});
