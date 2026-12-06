import { describe, expect, it } from 'vitest';
import {
  applicationProfileSchema,
  contactsFromResume,
  draftApplicationProfile,
  EMPTY_APPLICATION_PROFILE,
  locationFromResume,
  nameFromResume,
  profileFromRow,
  splitName,
} from '../application-profile';

const RESUME_HEAD = `JORDAN ÁLVAREZ
Austin, TX · (512) 555-0142 · jordan@example.com
linkedin.com/in/jordan-alvarez · github.com/jalvarez

EXPERIENCE
Acme Corp ... reference: Sam Lee, 512-555-0199, github.com/acme-internal/tools`;

describe('applicationProfileSchema', () => {
  it('trims, turns blanks into "not set", and adds https to bare links', () => {
    const parsed = applicationProfileSchema.parse({
      ...EMPTY_APPLICATION_PROFILE,
      first_name: '  Jordan ',
      last_name: '',
      linkedin_url: 'linkedin.com/in/jordan',
      website_url: 'https://jordan.dev',
      phone: '+1 (512) 555-0142',
      email: 'jordan@example.com',
    });
    expect(parsed).toMatchObject({
      first_name: 'Jordan',
      last_name: null,
      linkedin_url: 'https://linkedin.com/in/jordan',
      website_url: 'https://jordan.dev',
      phone: '+1 (512) 555-0142',
    });
  });

  it('rejects addresses, emails and phones that are not', () => {
    const bad = (patch: object) => applicationProfileSchema.safeParse({ ...EMPTY_APPLICATION_PROFILE, ...patch }).success;
    expect(bad({ linkedin_url: 'not a link' })).toBe(false);
    expect(bad({ email: 'jordan@' })).toBe(false);
    expect(bad({ phone: '555' })).toBe(false);
    expect(bad({ phone: 'call me' })).toBe(false);
    expect(bad({ work_authorized: 'yes' })).toBe(false);
  });
});

describe('drafting from what Weavio knows', () => {
  it('splits a name', () => {
    expect(splitName('Jordan Álvarez')).toEqual({ first: 'Jordan', last: 'Álvarez' });
    expect(splitName('Mary Anne de la Cruz')).toEqual({ first: 'Mary', last: 'Anne de la Cruz' });
    expect(splitName('Cher')).toEqual({ first: 'Cher', last: null });
    expect(splitName(null)).toEqual({ first: null, last: null });
  });

  it('reads the name and home city from the top of the resume', () => {
    expect(nameFromResume(RESUME_HEAD)).toBe('Jordan Álvarez');
    expect(nameFromResume('Jesse Briggs\njesse@example.com')).toBe('Jesse Briggs');
    expect(nameFromResume('RESUME\nJesse Briggs')).toBeNull();
    expect(nameFromResume('Senior analyst with 7 years of experience in finance')).toBeNull();
    expect(locationFromResume(RESUME_HEAD)).toEqual({ city: 'Austin', region: 'TX', country: null });
    expect(locationFromResume('Jesse Briggs\njesse@example.com · (541) 555-0100 · Portland, OR')).toEqual({
      city: 'Portland',
      region: 'OR',
      country: null,
    });
    expect(locationFromResume('Name\nSan Francisco, California, USA')).toEqual({
      city: 'San Francisco',
      region: 'California',
      country: 'USA',
    });
    expect(locationFromResume('No location here')).toEqual({ city: null, region: null, country: null });
  });

  it("takes the candidate's own phone and links from the top of the resume", () => {
    expect(contactsFromResume(RESUME_HEAD)).toEqual({
      phone: '(512) 555-0142',
      linkedin_url: 'https://linkedin.com/in/jordan-alvarez',
      github_url: 'https://github.com/jalvarez',
    });
    expect(contactsFromResume(`${'x'.repeat(1600)} (512) 555-0142`)).toMatchObject({ phone: null });
    expect(contactsFromResume(null)).toEqual({ phone: null, linkedin_url: null, github_url: null });
  });

  it('assembles a draft', () => {
    expect(
      draftApplicationProfile({
        fullName: null,
        email: 'jordan@example.com',
        resumeText: RESUME_HEAD,
      }),
    ).toEqual({
      ...EMPTY_APPLICATION_PROFILE,
      first_name: 'Jordan',
      last_name: 'Álvarez',
      email: 'jordan@example.com',
      city: 'Austin',
      region: 'TX',
      phone: '(512) 555-0142',
      linkedin_url: 'https://linkedin.com/in/jordan-alvarez',
      github_url: 'https://github.com/jalvarez',
    });
  });

  it('keeps only the profile fields of a stored row', () => {
    const row = { ...EMPTY_APPLICATION_PROFILE, first_name: 'J', user_id: 'u1', updated_at: 'now' };
    expect(profileFromRow(row)).toEqual({ ...EMPTY_APPLICATION_PROFILE, first_name: 'J' });
  });
});
