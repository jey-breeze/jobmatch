import { describe, expect, it } from 'vitest';
import { stripBoilerplate, MAX_DESCRIPTION_CHARS } from '../normalize';

// Fixtures are single-line, matching the normalized text stripBoilerplate sees
// (normalizeText collapses newlines before this runs).
const REAL = 'We are hiring a Senior Backend Engineer to own our payments platform. You will design services in TypeScript and Postgres, mentor two engineers, and carry the on-call pager one week in four.';

describe('stripBoilerplate', () => {
  it('removes an EEO / equal-opportunity statement but keeps the role content', () => {
    const eeo =
      'Acme is an equal opportunity employer. All qualified applicants will receive consideration for employment without regard to race, color, religion, sex, or national origin.';
    const out = stripBoilerplate(`${REAL} ${eeo}`);
    expect(out).toContain('Senior Backend Engineer');
    expect(out).not.toMatch(/equal opportunity/i);
    expect(out).not.toMatch(/without regard to/i);
  });

  it('removes an application-instruction footer', () => {
    const footer = 'To apply, please submit your resume and cover letter through our portal. Apply today!';
    const out = stripBoilerplate(`${REAL} ${footer}`);
    expect(out).toContain('payments platform');
    expect(out).not.toMatch(/to apply/i);
    expect(out).not.toMatch(/submit your resume/i);
  });

  it('removes a generic benefits blurb', () => {
    const benefits =
      'We offer a competitive salary and comprehensive health, dental, and vision coverage. Enjoy unlimited PTO and a 401k match.';
    const out = stripBoilerplate(`${REAL} ${benefits}`);
    expect(out).toContain('mentor two engineers');
    expect(out).not.toMatch(/competitive salary/i);
    expect(out).not.toMatch(/unlimited pto/i);
  });

  it('NEVER removes deal-breaker signal the matcher depends on', () => {
    const withDealbreakers =
      'This role requires an active TS/SCI security clearance. Expect travel up to 50%. We are an equal opportunity employer.';
    const out = stripBoilerplate(withDealbreakers);
    // The EEO sentence goes; clearance + travel must survive for detectDealbreakers.
    expect(out).toMatch(/security clearance/i);
    expect(out).toMatch(/travel up to 50%/i);
    expect(out).not.toMatch(/equal opportunity/i);
  });

  it('is conservative: leaves a description with no boilerplate untouched', () => {
    expect(stripBoilerplate(REAL)).toBe(REAL);
  });

  it('bails and returns the original when stripping would gut the text', () => {
    // A description that is almost entirely benefits/EEO — over-matching here
    // would leave almost nothing, so the safety valve returns it whole.
    const mostlyBoilerplate =
      'We offer a competitive salary. Comprehensive medical, dental and vision. Unlimited PTO. We are an equal opportunity employer.';
    expect(stripBoilerplate(mostlyBoilerplate)).toBe(mostlyBoilerplate);
  });

  it('handles null, empty, and single-sentence input', () => {
    expect(stripBoilerplate(null)).toBe('');
    expect(stripBoilerplate('')).toBe('');
    expect(stripBoilerplate('One sentence with no boilerplate at all')).toBe(
      'One sentence with no boilerplate at all',
    );
  });

  it('MAX_DESCRIPTION_CHARS was lowered to 8000', () => {
    expect(MAX_DESCRIPTION_CHARS).toBe(8000);
  });
});
