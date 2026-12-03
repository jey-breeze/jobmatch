import { describe, expect, it } from 'vitest';
import { jobFieldOf } from '../field';

describe('jobFieldOf', () => {
  it.each([
    ['Senior Software Engineer', 'engineering'],
    ['Staff Site Reliability Engineer', 'engineering'],
    ['IT Support Specialist', 'engineering'],
    ['Data Engineer', 'data'],
    ['Machine Learning Engineer', 'data'],
    ['Senior Product Manager, Platform', 'product'],
    ['Senior Product Designer', 'design'],
    ['Enterprise Account Executive', 'sales'],
    ['Medical Sales Representative', 'sales'],
    ['Sales Engineer', 'sales'],
    ['Product Marketing Manager', 'marketing'],
    ['Marketing Analyst', 'marketing'],
    ['Senior Customer Success Manager', 'support'],
    ['Executive Assistant', 'operations'],
    ['Data Entry Clerk', 'operations'],
    ['Tax Accountant', 'finance'],
    ['Senior Recruiting Coordinator', 'people'],
    ["Workers' Compensation Attorney", 'legal'],
    ['Registered Nurse, Pre-Op', 'healthcare'],
    ['Medical Assistant', 'healthcare'],
    ['Auxiliaire de vie H/F', 'healthcare'],
    ['Part Time Virtual Teacher - Science', 'education'],
    ['CDL A Truck Driver', 'trades'],
    ['Customer Delivery Driver', 'trades'],
    ['Assistant Store Manager', 'hospitality'],
    ['Join Our Talent Community', 'other'],
    ['Wildcard', 'other'],
  ])('%s is %s', (title, field) => {
    expect(jobFieldOf(title)).toBe(field);
  });

  it('reads the head of the title before the rest', () => {
    // An operations job that happens to sit in People.
    expect(jobFieldOf('Program Manager, People Operations')).toBe('operations');
    // Nothing in the head, so the rest decides.
    expect(jobFieldOf('Senior Manager - Sales')).toBe('sales');
  });

  it('matches whole words only', () => {
    // "it" inside "Recruitment" or "Security" is not IT.
    expect(jobFieldOf('Unit Coordinator')).toBe('operations');
    expect(jobFieldOf('Officer')).toBe('other');
  });
});
