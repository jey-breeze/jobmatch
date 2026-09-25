import { describe, expect, it } from 'vitest';
import { companyInitials, monthYear, nameForFile, tailoredResumeFilename } from '../filename';

const SEPT_26 = new Date('2026-09-15T12:00:00Z');

describe('tailoredResumeFilename', () => {
  it('builds FirstLast + company initials + month and year', () => {
    expect(
      tailoredResumeFilename({ name: 'Jesse Briggs', company: 'Nike', format: 'docx', date: SEPT_26, timeZone: 'UTC' }),
    ).toBe('JesseBriggsNSept26.docx');
  });

  it('keeps the format', () => {
    expect(
      tailoredResumeFilename({ name: 'Jesse Briggs', company: 'Anduril Industries', format: 'pdf', date: SEPT_26, timeZone: 'UTC' }),
    ).toBe('JesseBriggsAISept26.pdf');
  });

  it('falls back to "Resume" with no name, and leaves out a missing company', () => {
    expect(tailoredResumeFilename({ name: null, company: null, format: 'docx', date: SEPT_26, timeZone: 'UTC' })).toBe(
      'ResumeSept26.docx',
    );
  });
});

describe('nameForFile', () => {
  it('capitalizes each word and runs them together', () => {
    expect(nameForFile('jesse briggs')).toBe('JesseBriggs');
    expect(nameForFile('Mary Jane Watson')).toBe('MaryJaneWatson');
  });

  it('keeps the rest of each word as written, and only ASCII letters and digits', () => {
    expect(nameForFile('Ronald McDonald')).toBe('RonaldMcDonald');
    expect(nameForFile('Zoë "Z" O’Neil')).toBe('ZoeZONeil');
    expect(nameForFile('Anne-Marie Smith-Jones')).toBe('AnneMarieSmithJones');
  });

  it('is empty for no name', () => {
    expect(nameForFile(null)).toBe('');
    expect(nameForFile('  ')).toBe('');
  });
});

describe('companyInitials', () => {
  it('takes the first letter of each word', () => {
    expect(companyInitials('Nike')).toBe('N');
    expect(companyInitials('Anduril Industries')).toBe('AI');
    expect(companyInitials('D.E. Shaw')).toBe('DES');
    expect(companyInitials('NVIDIA')).toBe('N');
  });

  it('leaves out legal endings', () => {
    expect(companyInitials('Acme, Inc.')).toBe('A');
    expect(companyInitials('Palantir Technologies Inc')).toBe('PT');
    expect(companyInitials('The Home Depot')).toBe('HD');
  });

  it('keeps a name made only of such words rather than dropping it', () => {
    expect(companyInitials('The Company')).toBe('TC');
  });

  it('is empty for no company', () => {
    expect(companyInitials(null)).toBe('');
  });
});

describe('monthYear', () => {
  it('abbreviates the month and keeps two digits of the year', () => {
    const at = (iso: string) => monthYear(new Date(iso), 'UTC');
    expect(at('2026-01-10T00:00:00Z')).toBe('Jan26');
    expect(at('2026-06-10T00:00:00Z')).toBe('Jun26');
    expect(at('2026-09-10T00:00:00Z')).toBe('Sept26');
    expect(at('2027-12-10T00:00:00Z')).toBe('Dec27');
  });

  it('uses the given time zone at a month boundary', () => {
    const lateSept30InCalifornia = new Date('2026-10-01T03:00:00Z');
    expect(monthYear(lateSept30InCalifornia, 'America/Los_Angeles')).toBe('Sept26');
    expect(monthYear(lateSept30InCalifornia, 'UTC')).toBe('Oct26');
  });

  it("falls back rather than failing on a zone it doesn't know", () => {
    expect(monthYear(new Date('2026-09-15T12:00:00Z'), 'Not/AZone')).toMatch(/^Sept26$/);
  });
});
