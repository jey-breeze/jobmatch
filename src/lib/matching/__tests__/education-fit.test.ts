import { describe, expect, it } from 'vitest';
import { educationFit } from '../features';
import { highestDegreeMentioned } from '@/lib/education';

describe('educationFit', () => {
  it('treats a posting with no stated requirement as one less barrier', () => {
    // Not the neutral 0.5: "no degree needed" is genuinely mildly good news.
    expect(educationFit(null, false, 'bachelors')).toBe(0.6);
    expect(educationFit(null, false, null)).toBe(0.6);
  });

  it('is neutral when the candidate’s education is unknown', () => {
    // Most heuristically-parsed résumés yield no degree. Absence of evidence
    // must not read as absence of the degree.
    expect(educationFit('masters', false, null)).toBe(0.5);
  });

  it('is a full match when the candidate meets or exceeds the bar', () => {
    expect(educationFit('bachelors', false, 'bachelors')).toBe(1);
    // Holding more than asked says nothing bad about the fit — unlike
    // experience, this is never penalised.
    expect(educationFit('bachelors', false, 'phd')).toBe(1);
    expect(educationFit('associates', false, 'masters')).toBe(1);
  });

  it('softens a shortfall when the posting accepts equivalent experience', () => {
    expect(educationFit('bachelors', true, null)).toBe(0.5);
    expect(educationFit('masters', true, 'bachelors')).toBe(0.7);
    // Without the escape hatch the same gap scores lower.
    expect(educationFit('masters', false, 'bachelors')).toBe(0.45);
  });

  it('penalises a large shortfall harder than a small one', () => {
    expect(educationFit('masters', false, 'bachelors')).toBe(0.45);
    expect(educationFit('phd', false, 'bachelors')).toBe(0.2);
  });
});

describe('highestDegreeMentioned (résumé reading)', () => {
  it('takes the highest degree present, with no preferred/required logic', () => {
    // A résumé listing both describes someone who holds both.
    expect(
      highestDegreeMentioned('B.S. in Biology, 2014\nM.S. in Statistics, 2016'),
    ).toBe('masters');
  });

  it('reads a doctorate', () => {
    expect(highestDegreeMentioned('Ph.D. in Computer Science, MIT')).toBe('phd');
  });

  it('inherits the ambiguity guards from the shared patterns', () => {
    // The same traps that plague job postings appear on résumés — a skills
    // section listing MS Office must not become a Master's.
    expect(highestDegreeMentioned('Skills: MS Office, MS Excel, Tableau')).toBeNull();
    expect(highestDegreeMentioned('Boston, MA · open to relocation')).toBeNull();
  });

  it.each([
    ['M.S. Statistics, Stanford', 'masters'],
    ['B.S. Biology 2014; M.S. Statistics 2016', 'masters'],
    ['B.A. Economics, 2011', 'bachelors'],
    ['Ph.D. Computer Science', 'phd'],
  ])('reads a dotted abbreviation with no "in": %s', (text, expected) => {
    // Résumés routinely write "M.S. Statistics" without the "in" that job
    // postings use. The dotted form carries it: Microsoft is written "MS",
    // never "M.S.", so dots alone disambiguate.
    expect(highestDegreeMentioned(text)).toBe(expected);
  });

  it('returns null when no degree is claimed', () => {
    expect(highestDegreeMentioned('Self-taught engineer, 10 years shipping products.')).toBeNull();
  });
});
