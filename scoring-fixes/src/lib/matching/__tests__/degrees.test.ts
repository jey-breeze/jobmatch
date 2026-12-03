import { describe, expect, it } from 'vitest';
import { degreeFieldsFrom, degreeRow, isWorkAuthorization, parseDegreeAsk, subjectMatches } from '../degrees';
import { qualificationRows, requirementRows } from '../requirements';
import type { PostingRequirement } from '@/lib/jobs/read-posting';

const req = (label: string, kind: PostingRequirement['kind'] = 'credential'): PostingRequirement => ({
  label,
  kind,
  area: null,
  years: null,
});

describe('parseDegreeAsk', () => {
  it('reads level, subjects and whether related fields count', () => {
    expect(parseDegreeAsk("Bachelor's degree in Business, Finance, IT/Data, or Engineering")).toEqual({
      level: 'bachelors',
      fields: ['business', 'finance', 'it', 'data', 'engineering'],
      relatedOk: false,
    });
    expect(parseDegreeAsk("Bachelor's in Computer Science, Engineering, or related field")).toMatchObject({
      fields: ['computer science', 'engineering'],
      relatedOk: true,
    });
  });

  it('prefers "in" over "of" and reads a subject placed before "degree"', () => {
    expect(parseDegreeAsk('Bachelor of Science in Accounting')?.fields).toEqual(['accounting']);
    expect(parseDegreeAsk('Engineering degree')?.fields).toEqual(['engineering']);
    expect(parseDegreeAsk('Master of Public Policy')).toMatchObject({ level: 'masters', fields: ['public policy'] });
  });

  it('is a plain degree when no subject is named', () => {
    expect(parseDegreeAsk("Bachelor's degree")).toEqual({ level: 'bachelors', fields: [], relatedOk: false });
  });

  it('ignores things that are not degrees', () => {
    expect(parseDegreeAsk('3+ years experience')).toBeNull();
    expect(parseDegreeAsk('SQL or other data querying tools')).toBeNull();
    expect(parseDegreeAsk('A high degree of autonomy')).toBeNull();
  });
});

describe('degreeFieldsFrom', () => {
  it('reads spelled-out and abbreviated degrees, in either case', () => {
    const text = `EDUCATION
University of San Francisco, MBA, expected 2027
San Francisco State University, Bachelor of Arts in Political Science, 2016
B.S. Computer Science, 2010`;
    const fields = degreeFieldsFrom(text);
    expect(fields).toEqual(expect.arrayContaining(['political science', 'computer science', 'business administration']));
    // The scorer reads a lowercased copy; it must find the same subjects.
    expect(degreeFieldsFrom(text.toLowerCase()).sort()).toEqual(fields.sort());
  });

  it('does not mistake ordinary words for degrees', () => {
    expect(degreeFieldsFrom('Served as program manager. Worked with MS Excel and as a lead.')).toEqual([]);
  });

  it('finds nothing in an empty résumé', () => {
    expect(degreeFieldsFrom(null)).toEqual([]);
  });
});

describe('subjectMatches', () => {
  it('knows common other names for a subject', () => {
    expect(subjectMatches(['it'], ['information systems'])).toBe(true);
    expect(subjectMatches(['business'], ['business administration'])).toBe(true);
    expect(subjectMatches(['computer science'], ['political science'])).toBe(false);
  });
});

describe('degreeRow', () => {
  const ask = (label: string) => {
    const a = parseDegreeAsk(label);
    if (!a) throw new Error('not a degree');
    return a;
  };

  it('is unmet for the right level in the wrong subject', () => {
    const label = "Bachelor's degree in Business, Finance, IT/Data, or Engineering";
    expect(degreeRow(label, ask(label), 'bachelors', ['political science'])).toEqual({
      label,
      status: 'unmet',
      reason: 'your degree is in political science',
    });
  });

  it('is unknown when the posting accepts related fields', () => {
    const label = "Bachelor's in Computer Science or related field";
    expect(degreeRow(label, ask(label), 'bachelors', ['political science']).status).toBe('unknown');
  });

  it('is met when the subject fits', () => {
    const label = "Bachelor's in Business or Finance";
    expect(degreeRow(label, ask(label), 'masters', ['business administration']).status).toBe('met');
  });

  it("is unknown, not unmet, when the résumé's subject can't be read", () => {
    const label = "Bachelor's in Engineering";
    expect(degreeRow(label, ask(label), 'bachelors', [])).toMatchObject({ status: 'unknown' });
  });

  it('is unmet for too low a level', () => {
    const label = "Master's in Public Policy";
    expect(degreeRow(label, ask(label), 'bachelors', ['public policy']).status).toBe('unmet');
  });
});

describe('the checklist with degrees', () => {
  const resumeText = 'Bachelor of Arts in Political Science, 2016';
  const candidate = { yearsExperience: 9, educationLevel: 'bachelors', resumeText };
  const facts = {
    yearsExperienceMin: 3,
    educationLevel: 'bachelors',
    educationEquivalentOk: false,
    employmentType: 'full_time',
    sponsorship: 'unstated',
  };

  it('shows one degree row, checked for subject, instead of a level row plus an unchecked one', () => {
    const rows = requirementRows(facts, candidate, [req("Bachelor's degree in Business, Finance, IT/Data, or Engineering")]);
    const degreeRows = rows.filter((r) => /bachelor/i.test(r.label));
    expect(degreeRows).toEqual([
      {
        label: "Bachelor's degree in Business, Finance, IT/Data, or Engineering",
        status: 'unmet',
        reason: 'your degree is in political science',
      },
    ]);
  });

  it('merges a generic degree ask with the level row', () => {
    const rows = requirementRows(facts, candidate, [req("Bachelor's degree")]);
    expect(rows.filter((r) => /bachelor/i.test(r.label))).toHaveLength(1);
  });

  it('leaves work authorization out of the score but on the card', () => {
    const extracted = [req('US work authorization without sponsorship')];
    expect(requirementRows(facts, candidate, extracted).some((r) => /authori/i.test(r.label))).toBe(true);
    expect(qualificationRows(facts, candidate, extracted).some((r) => /authori/i.test(r.label))).toBe(false);
  });

  it('counts an internship against an experienced candidate', () => {
    const internship = { ...facts, employmentType: 'internship', yearsExperienceMin: null };
    expect(qualificationRows(internship, candidate)).toContainEqual(
      expect.objectContaining({ label: 'Internship', status: 'unmet' }),
    );
  });

  it("doesn't trust an internship label on a posting that asks for years", () => {
    const mislabelled = { ...facts, employmentType: 'internship', yearsExperienceMin: 3 };
    expect(qualificationRows(mislabelled, candidate).some((r) => r.label === 'Internship')).toBe(false);
  });
});

describe('isWorkAuthorization', () => {
  it('spots right-to-work asks and nothing else', () => {
    expect(isWorkAuthorization('US work authorization')).toBe(true);
    expect(isWorkAuthorization('Must be eligible to work in the UK')).toBe(true);
    expect(isWorkAuthorization('Vendor management')).toBe(false);
  });
});
