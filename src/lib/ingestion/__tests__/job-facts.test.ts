import { describe, expect, it } from 'vitest';
import {
  extractEducation,
  extractEmploymentType,
  extractJobFacts,
  extractSponsorship,
  extractTravelRequired,
  extractYearsExperience,
} from '../job-facts';

/**
 * Every string below is real text sampled from the corpus. The traps are the
 * point: a naive reading of these produces requirements the posting never made,
 * which would hide jobs from people who qualify for them.
 */

describe('extractEducation', () => {
  it('does not promote a PREFERRED degree into a requirement', () => {
    // The single most common trap in the corpus. Reading the highest degree
    // mentioned would gate this job on a Master's the posting explicitly only
    // prefers.
    const r = extractEducation(
      'Education and Experience: Bachelor’s degree in related field, Master’s degree preferred. 10 years of experience;',
    );
    expect(r.level).toBe('bachelors');
  });

  it('handles required and preferred stated in the same sentence', () => {
    const r = extractEducation(
      'Bachelor’s degree required; Master’s degree in epidemiology, public health or other health sciences preferred.',
    );
    expect(r.level).toBe('bachelors');
  });

  it('reads a genuinely required Master’s', () => {
    // The Autodesk posting: a Master's really is the gate here.
    const r = extractEducation(
      'Minimum Requirements: Master’s degree in Architecture, Design, Business Administration, or related field and 2 years of experience in the job offered.',
    );
    expect(r.level).toBe('masters');
  });

  it('flags "or equivalent experience" so the degree is not treated as a gate', () => {
    const r = extractEducation(
      'Bachelor’s degree in Computer Science, Engineering, or a related field, or equivalent practical experience.',
    );
    expect(r.level).toBe('bachelors');
    expect(r.equivalentOk).toBe(true);
  });

  it('accepts straight apostrophes and bare "Bachelor degree"', () => {
    expect(extractEducation("Bachelor's degree is required").level).toBe('bachelors');
    expect(extractEducation('Bachelor degree is required').level).toBe('bachelors');
  });

  it('does not treat an associate degree posting as requiring a bachelor’s', () => {
    const r = extractEducation(
      'Associate degree in business administration, or a related field, bachelor’s degree preferred.',
    );
    expect(r.level).toBe('associates');
  });

  // Bare abbreviations are the sharpest edge here: "MS" is Microsoft far more
  // often than Master of Science, and a false positive gates a job on a degree
  // the posting never asked for.
  it.each([
    'Proficiency in MS Office required',
    'Experience with MS Excel and MS Teams',
    'Comfortable in Windows, MS Word, and Google Docs',
    'Our office is in Boston, MA and we work hybrid',
  ])('does not read a software name or state code as a degree: %s', (text) => {
    expect(extractEducation(text).level).toBeNull();
  });

  it.each([
    ['MS in Statistics required', 'masters'],
    ['M.S. degree in Physics', 'masters'],
    ['Must hold an MBA', 'masters'],
    ['PhD in Machine Learning required', 'phd'],
  ])('still reads a real abbreviated degree: %s', (text, expected) => {
    expect(extractEducation(text).level).toBe(expected);
  });

  it.each([
    ['MS or PhD in Computer Science required', 'masters'],
    ['BS/MS in Engineering', 'bachelors'],
  ])('takes the LOWER of alternatives: %s', (text, expected) => {
    // "MS or PhD" means an MS is enough. Taking the higher would overstate the
    // bar and hide the job from candidates the posting would accept.
    expect(extractEducation(text).level).toBe(expected);
  });

  it.each([
    // Real posting text: a personality trait in a bulleted list.
    'Effective Communicator Inherent Empathy Master of Priorities Motivator',
    'We want someone who is a master of their craft.',
  ])('does not read "master of <thing>" as a degree: %s', (text) => {
    expect(extractEducation(text).level).toBeNull();
  });

  it('respects a NICE TO HAVE heading above the degree', () => {
    // Real posting: the Master's is required, the PhD is a bonus. Reading only
    // the PhD's own clause finds no preference word and marks it required,
    // hiding the job from everyone without a doctorate.
    const text = `WE'RE LOOKING FOR SOMEONE WHO HAS: - Master's degree or equivalent experience in modeling & simulation
NICE TO HAVE: - PhD degree in related engineering field - 7+ years of experience`;
    expect(extractEducation(text).level).toBe('masters');
  });

  it('still reads a degree under a required heading', () => {
    const text = `Minimum Qualifications: - Bachelor's degree in Computer Science`;
    expect(extractEducation(text).level).toBe('bachelors');
  });

  it('returns null when no degree is mentioned', () => {
    expect(extractEducation('We care about what you can do, not where you studied.').level).toBeNull();
  });
});

describe('extractYearsExperience', () => {
  it.each([
    ['10 years of experience in membership promotion', 10],
    ['7 – 10 years of product management experience', 7], // range takes the low end
    ['3-5 years of experience in fellowship management', 3],
    ['20+ years experience leading legal teams', 20],
    ['Minimum 5 years of relevant experience in an evidence-based clinical', 5],
    ['Minimum of seven years of progressively responsible fundraising experience', 7],
    ['Experience: 2+ years in customer service, specifically for a home service', 2],
    ['Minimum of 5 years in an Account Management or Success role', 5],
  ])('reads %s as %i', (text, expected) => {
    expect(extractYearsExperience(text)).toBe(expected);
  });

  it('takes the headline requirement, not a qualifying sub-clause', () => {
    // "including at least 1 year" narrows the 4 — it does not replace it.
    expect(
      extractYearsExperience('Has 4+ years of professional experience, including at least 1 year in X'),
    ).toBe(4);
  });

  it('ignores a year figure that is not about experience', () => {
    expect(extractYearsExperience('Founded 12 years ago, we now serve 400 customers.')).toBeNull();
    expect(extractYearsExperience('Unlimited PTO after 2 years of tenure vests fully.')).not.toBe(400);
  });

  it('returns null when no figure is given', () => {
    expect(extractYearsExperience('We are looking for a thoughtful engineer.')).toBeNull();
  });
});

describe('extractSponsorship', () => {
  it('reads an explicit refusal', () => {
    expect(extractSponsorship('We are unable to sponsor visas at this time.')).toBe('not_offered');
    expect(extractSponsorship('No visa sponsorship is available for this role.')).toBe('not_offered');
  });

  it('reads an explicit offer', () => {
    expect(extractSponsorship('Visa sponsorship is available for this position.')).toBe('offered');
    expect(extractSponsorship('We will sponsor the right candidate.')).toBe('offered');
  });

  it('treats silence as unstated, never as refusal', () => {
    // The distinction that matters most: a posting that says nothing about
    // sponsorship is not a posting that refuses it.
    expect(extractSponsorship('Senior Engineer. Join our platform team.')).toBe('unstated');
  });

  it('prefers the restrictive reading when both appear', () => {
    expect(
      extractSponsorship('We sponsor H-1B transfers, but cannot sponsor new petitions.'),
    ).toBe('not_offered');
  });
});

describe('extractTravelRequired', () => {
  it.each([
    'Must be available to work on projects at various, unanticipated sites throughout the United States.',
    'Ability to travel.',
    'Willingness to travel up to 25%',
    'This role requires travel to client sites throughout the region.',
    'Frequent travel is expected.',
  ])('detects travel in: %s', (text) => {
    expect(extractTravelRequired(text)).toBe(true);
  });

  it('does not fire on unrelated uses of the word', () => {
    expect(extractTravelRequired('Travel reimbursement and a commuter benefit are included.')).toBe(
      false,
    );
  });
});

describe('extractEmploymentType', () => {
  it('prefers the most specific type', () => {
    // Internship postings routinely also say "full-time".
    expect(extractEmploymentType('This is a full-time summer internship program.')).toBe(
      'internship',
    );
  });

  it.each([
    ['This is a contract position through December.', 'contract'],
    ['Full-time, permanent role with benefits.', 'full_time'],
    ['Join our growing team.', 'unstated'],
  ])('reads %s as %s', (text, expected) => {
    expect(extractEmploymentType(text)).toBe(expected);
  });
});

describe('extractJobFacts', () => {
  it('reads the Autodesk posting end to end', () => {
    const facts = extractJobFacts({
      title: 'Customer Success Manager',
      description: `Must be available to work on projects at various, unanticipated sites throughout the United States. Telecommuting is permitted.
Minimum Requirements: Master’s degree in Architecture, Design, Business Administration, or related field and 2 years of experience in the job offered.`,
    });

    expect(facts.educationLevel).toBe('masters');
    expect(facts.yearsExperienceMin).toBe(2);
    // The gap this whole module was written to close.
    expect(facts.travelRequired).toBe(true);
    expect(facts.sponsorship).toBe('unstated');
  });

  it('reads seniority from the title', () => {
    expect(extractJobFacts({ title: 'Staff Product Designer' }).seniorityLevel).toBe('staff');
  });

  it('is all-nulls for an empty posting rather than guessing', () => {
    const facts = extractJobFacts({ title: 'Coordinator', description: '' });
    expect(facts.educationLevel).toBeNull();
    expect(facts.yearsExperienceMin).toBeNull();
    expect(facts.sponsorship).toBe('unstated');
    expect(facts.travelRequired).toBe(false);
    expect(facts.employmentType).toBe('unstated');
  });
});
