import { describe, expect, it } from 'vitest';
import { parseQuickAdd } from '../QuickAdd';

describe('parseQuickAdd', () => {
  it('splits "Name, Company" on the first comma', () => {
    expect(parseQuickAdd('Maya Rodriguez, Ramp')).toEqual({
      name: 'Maya Rodriguez',
      company: 'Ramp',
      linkedin: null,
    });
  });

  it('keeps later commas in the company', () => {
    expect(parseQuickAdd('Sam Lee, Acme, Inc.')).toEqual({
      name: 'Sam Lee',
      company: 'Acme, Inc.',
      linkedin: null,
    });
  });

  it('treats a lone name as a name with no company', () => {
    expect(parseQuickAdd('Priya Raman')).toEqual({
      name: 'Priya Raman',
      company: null,
      linkedin: null,
    });
  });

  it('routes a LinkedIn URL to the linkedin field and leaves the name blank', () => {
    // A URL cannot tell us a real name; a blank the user fills beats a wrong guess.
    expect(parseQuickAdd('https://www.linkedin.com/in/maya-rodriguez-8b3a21')).toEqual({
      name: '',
      company: null,
      linkedin: 'https://www.linkedin.com/in/maya-rodriguez-8b3a21',
    });
  });

  it('adds a protocol to a bare linkedin.com paste', () => {
    expect(parseQuickAdd('linkedin.com/in/sam')?.linkedin).toBe('https://linkedin.com/in/sam');
  });

  it('is null for empty input', () => {
    expect(parseQuickAdd('   ')).toBeNull();
  });
});
