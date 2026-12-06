import { describe, expect, it } from 'vitest';
import {
  degreeFieldsFrom,
  degreeRow,
  degreesFrom,
  describeDegree,
  highestCompletedLevel,
  isWorkAuthorization,
  parseDegreeAsk,
  subjectMatches,
  type ResumeDegree,
} from '../degrees';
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
      equivalentOk: false,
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
    expect(parseDegreeAsk("Bachelor's degree")).toEqual({
      level: 'bachelors',
      fields: [],
      relatedOk: false,
      equivalentOk: false,
    });
  });

  it('sets the bar at the lowest level named', () => {
    expect(parseDegreeAsk('BS or MS in Engineering or Computer Science')).toMatchObject({
      level: 'bachelors',
      fields: ['engineering', 'computer science'],
    });
    expect(parseDegreeAsk("Bachelor's required, Master's preferred")?.level).toBe('bachelors');
    expect(parseDegreeAsk("Master's degree or PhD in Statistics")?.level).toBe('masters');
  });

  it('tells "or related field" apart from "or equivalent experience"', () => {
    expect(parseDegreeAsk("Bachelor's degree or equivalent education and work experience")).toMatchObject({
      relatedOk: false,
      equivalentOk: true,
    });
    expect(parseDegreeAsk("Bachelor's in Engineering or related field")).toMatchObject({
      relatedOk: true,
      equivalentOk: false,
    });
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

  it('finds nothing in an empty resume', () => {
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

const deg = (level: string | null, field: string | null, inProgress = false): ResumeDegree => ({
  level,
  field,
  inProgress,
});

describe('degreesFrom', () => {
  const now = new Date('2026-11-02T12:00:00Z');
  const text = `EDUCATION
University of San Francisco, MBA candidate, expected May 2027
San Francisco State University, Bachelor of Arts in Political Science, 2016
B.S. Computer Science, 2010`;

  it("keeps each degree's level, subject and status together", () => {
    expect(degreesFrom(text, now)).toEqual([
      deg('masters', 'business administration', true),
      deg('bachelors', 'political science'),
      deg('bachelors', 'computer science'),
    ]);
  });

  it('reads the lowercased copy the scorer uses the same way', () => {
    expect(degreesFrom(text.toLowerCase(), now)).toEqual(degreesFrom(text, now));
  });

  it('sees a degree as in progress from a range ending in present or a future year', () => {
    expect(degreesFrom('M.S. in Data Science, 2025 – Present', now)).toEqual([deg('masters', 'data science', true)]);
    expect(degreesFrom('BS in Nursing\nUniversity of Iowa, 2028', now)).toEqual([deg('bachelors', 'nursing', true)]);
    expect(degreesFrom('BS in Nursing, 2019', now)).toEqual([deg('bachelors', 'nursing')]);
  });

  it("doesn't take a school or a status word for a subject", () => {
    expect(degreesFrom("Bachelor's, University of Texas, 2015", now)).toEqual([deg('bachelors', null)]);
  });

  it('does not mistake ordinary words for degrees', () => {
    expect(degreesFrom('Served as program manager. Worked with MS Excel and as a lead.', now)).toEqual([]);
  });

  it('knows the highest finished level', () => {
    expect(highestCompletedLevel(degreesFrom(text, now))).toBe('bachelors');
  });
});

describe('degreeRow', () => {
  const ask = (label: string) => {
    const a = parseDegreeAsk(label);
    if (!a) throw new Error('not a degree');
    return a;
  };
  const row = (label: string, degrees: ResumeDegree[], equivalentOk = false) =>
    degreeRow(label, ask(label), degrees, equivalentOk);

  it('shows the degree it judged and checks level and specialty separately', () => {
    const label = 'BS or MS in Engineering or Computer Science';
    expect(row(label, [deg('bachelors', 'political science')])).toEqual({
      label,
      status: 'unmet',
      reason: 'your degree is in Political Science, not Engineering or Computer Science',
      degree: { have: "Bachelor's in Political Science", level: 'met', field: 'unmet', related: false },
    });
  });

  it('meets "BS or MS" with a bachelor\'s in the right subject', () => {
    const label = 'BS or MS in Engineering or Computer Science';
    expect(row(label, [deg('bachelors', 'mechanical engineering')]).status).toBe('met');
  });

  it('is not met for the right level in the wrong specialty', () => {
    const label = "Bachelor's in Engineering";
    expect(row(label, [deg('bachelors', 'political science')]).status).toBe('unmet');
  });

  it('counts a clearly related specialty when the posting allows related fields', () => {
    const label = "Bachelor's in Computer Science or related field";
    expect(row(label, [deg('bachelors', 'data science')])).toMatchObject({
      status: 'met',
      degree: { field: 'met', related: true },
    });
  });

  it('does not count an unrelated specialty, even when related fields are allowed', () => {
    const label = "Bachelor's in Engineering, Computer Science, or related field";
    expect(row(label, [deg('bachelors', 'political science')]).status).toBe('unmet');
  });

  it('only counts finished degrees', () => {
    const label = "Master's in Business or Finance";
    expect(row(label, [deg('bachelors', 'political science'), deg('masters', 'business administration', true)])).toMatchObject({
      status: 'unmet',
      reason: "your Master's in Business Administration isn't finished yet",
      degree: { have: "Master's in Business Administration (in progress)", level: 'met', field: 'met' },
    });
  });

  it('judges level and subject on the same degree', () => {
    // A CS bachelor's and an MBA don't add up to a master's in CS.
    const label = "Master's in Computer Science";
    expect(row(label, [deg('bachelors', 'computer science'), deg('masters', 'business administration')]).status).toBe(
      'unmet',
    );
  });

  it('is met by any finished degree that clears the bar', () => {
    const label = "Bachelor's in Business or Finance";
    expect(row(label, [deg('masters', 'business administration')]).status).toBe('met');
  });

  it('is unmet for too low a level', () => {
    const label = "Master's in Public Policy";
    expect(row(label, [deg('bachelors', 'public policy')])).toMatchObject({
      status: 'unmet',
      degree: { level: 'unmet', field: 'met' },
    });
  });

  it("is unclear, not unmet, when the specialty can't be read or no degree is found", () => {
    const label = "Bachelor's in Engineering";
    expect(row(label, [deg('bachelors', null)])).toMatchObject({ status: 'unknown', degree: { field: 'unknown' } });
    expect(row(label, [])).toMatchObject({ status: 'unknown', degree: { have: null } });
  });

  it('turns a miss into unclear when equivalent experience is accepted', () => {
    const label = "Bachelor's degree in Engineering or equivalent experience";
    expect(row(label, [deg('associates', 'business')]).status).toBe('unknown');
  });

  it('describes degrees in plain words', () => {
    expect(describeDegree(deg('masters', 'business administration', true))).toBe(
      "Master's in Business Administration (in progress)",
    );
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
      expect.objectContaining({
        label: "Bachelor's degree in Business, Finance, IT/Data, or Engineering",
        status: 'unmet',
        degree: expect.objectContaining({ have: "Bachelor's in Political Science", level: 'met', field: 'unmet' }),
      }),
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
