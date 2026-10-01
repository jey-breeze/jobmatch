import { describe, expect, it } from 'vitest';
import type { ApplicationProfileData } from '../../../src/lib/ext/protocol';
import {
  classifyField,
  declineOption,
  isPlaceholder,
  placeOption,
  textFor,
  valueOption,
  yesNoOption,
  type FieldDescriptor,
} from '../autofill/fields';

const field = (label: string, more: Partial<FieldDescriptor> = {}): FieldDescriptor => ({
  label,
  name: '',
  id: '',
  placeholder: '',
  autocomplete: '',
  type: 'text',
  ...more,
});

const PROFILE: ApplicationProfileData = {
  first_name: 'Jordan',
  last_name: 'Álvarez',
  preferred_name: null,
  pronouns: null,
  email: 'jordan@example.com',
  phone: '(512) 555-0142',
  city: 'Austin',
  region: 'TX',
  country: 'United States',
  postal_code: '78701',
  linkedin_url: 'https://linkedin.com/in/jordan',
  github_url: null,
  portfolio_url: null,
  website_url: 'https://jordan.dev',
  work_authorized: true,
  needs_sponsorship: false,
  willing_to_relocate: null,
  eeo_decline: true,
};

describe('classifyField', () => {
  it('reads the common contact fields from their labels', () => {
    expect(classifyField(field('First Name *'))).toBe('first_name');
    expect(classifyField(field('Last name'))).toBe('last_name');
    expect(classifyField(field('Preferred First Name'))).toBe('preferred_name');
    expect(classifyField(field('Full legal name'))).toBe('full_name');
    expect(classifyField(field('Name'))).toBe('full_name');
    expect(classifyField(field('Email address'))).toBe('email');
    expect(classifyField(field('Mobile number'))).toBe('phone');
    expect(classifyField(field('LinkedIn Profile'))).toBe('linkedin');
    expect(classifyField(field('GitHub URL'))).toBe('github');
    expect(classifyField(field('Personal website'))).toBe('website');
    expect(classifyField(field('ZIP code'))).toBe('postal_code');
    expect(classifyField(field('Location (City)'))).toBe('location');
    expect(classifyField(field('City'))).toBe('city');
    expect(classifyField(field('Country', { type: 'select' }))).toBe('country');
  });

  it('prefers autocomplete and input type, and falls back to name / id without a label', () => {
    expect(classifyField(field('Something odd', { autocomplete: 'given-name' }))).toBe('first_name');
    expect(classifyField(field('Contact', { autocomplete: 'section-a shipping postal-code' }))).toBe('postal_code');
    expect(classifyField(field('', { type: 'email' }))).toBe('email');
    expect(classifyField(field('', { name: 'linkedin_url' }))).toBe('linkedin');
    expect(classifyField(field('', { id: 'last-name' }))).toBe('last_name');
  });

  it('reads the eligibility and self-identification questions', () => {
    expect(classifyField(field('Are you legally authorized to work in the United States?', { type: 'radio' }))).toBe('work_authorized');
    expect(classifyField(field('Will you now or in the future require visa sponsorship?'))).toBe('needs_sponsorship');
    expect(classifyField(field('Are you willing to relocate?'))).toBe('willing_to_relocate');
    expect(classifyField(field('Voluntary Self-Identification of Gender'))).toBe('self_id');
    expect(classifyField(field('Veteran status'))).toBe('self_id');
    expect(classifyField(field('Are you Hispanic/Latino?'))).toBe('self_id');
  });

  it('never fills credentials, payment, government ids, pay or birth dates', () => {
    for (const label of ['Password', 'Confirm passcode', 'Card number', 'CVV', 'Social Security Number', 'Passport number', 'Date of birth', 'Desired salary', 'Compensation expectations']) {
      expect(classifyField(field(label))).toBeNull();
    }
    expect(classifyField(field('Email', { autocomplete: 'current-password' }))).toBeNull();
    expect(classifyField(field('Name on card', { autocomplete: 'cc-name' }))).toBeNull();
    expect(classifyField(field('Email', { type: 'password' }))).toBeNull();
    expect(classifyField(field('Phone', { type: 'hidden' }))).toBeNull();
  });

  it('leaves fields about someone or something else', () => {
    expect(classifyField(field('Company name'))).toBeNull();
    expect(classifyField(field("Reference's email"))).toBeNull();
    expect(classifyField(field('Referrer name'))).toBeNull();
    expect(classifyField(field('Hiring manager'))).toBeNull();
    expect(classifyField(field('Emergency contact phone'))).toBeNull();
    expect(classifyField(field("Your manager's email"))).toBeNull();
    expect(classifyField(field('Your current employer name'))).toBeNull();
    // ...but still answers questions to the applicant that name the employer.
    expect(classifyField(field('Are you legally authorized to work for this company?'))).toBe('work_authorized');
    expect(classifyField(field('Are you willing to relocate for this position?'))).toBe('willing_to_relocate');
  });

  it('leaves questions it does not recognise', () => {
    expect(classifyField(field('Why do you want to work here?', { type: 'textarea' }))).toBeNull();
    expect(classifyField(field('How did you hear about us?'))).toBeNull();
    expect(classifyField(field('What is the source of your right to work where this role is listed?'))).toBe('work_authorized');
  });
});

describe('textFor', () => {
  it('assembles what the profile knows, and null for what it does not', () => {
    expect(textFor('full_name', PROFILE)).toBe('Jordan Álvarez');
    expect(textFor('location', PROFILE)).toBe('Austin, TX');
    expect(textFor('portfolio', PROFILE)).toBeNull();
    expect(textFor('website', PROFILE)).toBe('https://jordan.dev');
    expect(textFor('website', { ...PROFILE, website_url: null, portfolio_url: 'https://folio.dev' })).toBe('https://folio.dev');
    expect(textFor('github', PROFILE)).toBeNull();
    expect(textFor('preferred_name', PROFILE)).toBeNull();
  });
});

describe('option pickers', () => {
  it('answers yes / no only when exactly one option says so', () => {
    expect(yesNoOption(['Select...', 'Yes', 'No'], true)).toBe(1);
    expect(yesNoOption(['Yes, I am authorized', 'No, I am not'], false)).toBe(1);
    expect(yesNoOption(['Yes - citizen', 'Yes - visa holder', 'No'], true)).toBeNull();
    expect(yesNoOption(['Nothing', 'Notable'], false)).toBeNull();
  });

  it('finds the decline option of a self-identification question', () => {
    expect(declineOption(['Male', 'Female', "I don't wish to answer"])).toBe(2);
    expect(declineOption(['Yes', 'No', 'Decline to self-identify'])).toBe(2);
    expect(declineOption(['Male', 'Female'])).toBeNull();
  });

  it('matches a value by its spellings', () => {
    expect(valueOption(['Canada', 'United States', 'United Kingdom'], 'USA')).toBe(1);
    expect(valueOption(['Texas', 'Utah'], 'TX')).toBe(0);
    expect(valueOption(['TX', 'UT'], 'Texas')).toBe(0);
    expect(valueOption(['Côte d’Ivoire', 'Cuba'], 'Cote d Ivoire')).toBe(0);
    expect(valueOption(['Canada', 'Mexico'], 'United States')).toBeNull();
  });

  it("reads a phone picker's dial code without confusing similar names", () => {
    const codes = ['United States Minor Outlying Islands +1', 'United States +1', 'Uruguay +598'];
    expect(valueOption(codes, 'United States')).toBe(1);
  });

  it('takes a partial match only when it is the only one', () => {
    expect(valueOption(['CA - California', 'TX - Texas'], 'Texas')).toBe(1);
    expect(valueOption(['North Texas', 'South Texas'], 'Texas')).toBeNull();
  });

  it('picks the place in the right region', () => {
    const places = ['Austin, Minnesota, United States', 'Austin, Texas, United States', 'Austintown, Ohio, United States'];
    expect(placeOption(places, 'Austin', 'TX')).toBe(1);
    expect(placeOption(places, 'Austin', null)).toBe(0);
    expect(placeOption(places, 'Dallas', 'TX')).toBeNull();
    expect(placeOption(places, null, 'TX')).toBeNull();
  });
});

describe('Workday list buttons', () => {
  it('reads "Select One" as a placeholder and a choice as a choice', () => {
    expect(isPlaceholder('Select One')).toBe(true);
    expect(isPlaceholder('select...')).toBe(true);
    expect(isPlaceholder('')).toBe(true);
    expect(isPlaceholder('United States of America')).toBe(false);
    expect(isPlaceholder('Yes')).toBe(false);
  });

  it('classifies a list button by its label, like any field', () => {
    expect(classifyField(field('Country*', { type: 'listbox' }))).toBe('country');
    expect(classifyField(field('State*', { type: 'listbox' }))).toBe('region');
    expect(classifyField(field('Are you legally authorized to work in the United States?*', { type: 'listbox' }))).toBe('work_authorized');
    expect(classifyField(field('Gender', { type: 'listbox' }))).toBe('self_id');
    // Fields the profile doesn't cover stay for the user.
    expect(classifyField(field('Phone Device Type*', { type: 'listbox' }))).toBeNull();
    expect(classifyField(field('How Did You Hear About Us?*', { type: 'listbox' }))).toBeNull();
    expect(classifyField(field('Country Phone Code*', { type: 'listbox' }))).toBeNull();
  });

  it('never types the whole number into part of one', () => {
    expect(classifyField(field('Phone Extension'))).toBeNull();
    expect(classifyField(field('Extension', { type: 'tel', name: 'phone-extension' }))).toBeNull();
    expect(classifyField(field('Phone Number*'))).toBe('phone');
    expect(classifyField(field('Mobile phone'))).toBe('phone');
  });

  it("matches Workday's option spellings to the profile's", () => {
    expect(valueOption(['Canada', 'United States of America', 'United Kingdom'], 'United States')).toBe(1);
    expect(valueOption(['California', 'Oregon', 'Washington'], 'OR')).toBe(1);
    expect(yesNoOption(['Yes', 'No'], true)).toBe(0);
    expect(declineOption(['Female', 'Male', 'I do not wish to answer'])).toBe(2);
  });
});
