import { describe, expect, it } from 'vitest';
import { departmentFactor, titleFit, titleHead, UNKNOWN_DEPARTMENT_FACTOR } from '../features';

const OPS = ['Operations Coordinator', 'Office Manager'];

describe('titleHead', () => {
  it('reads the title up to the first comma, dash, bracket or colon', () => {
    expect(titleHead('Program Manager, People Operations')).toBe('Program Manager');
    expect(titleHead('Customer Success Manager (Pharmacy)')).toBe('Customer Success Manager ');
    expect(titleHead('Operations Coordinator - Media')).toBe('Operations Coordinator');
    expect(titleHead('Analyst: Finance')).toBe('Analyst');
    expect(titleHead('People Operations Coordinator')).toBe('People Operations Coordinator');
    expect(titleHead('(Junior) Sales Operations Manager (m/f/d)')).toBe('Sales Operations Manager ');
  });
});

describe('departmentFactor', () => {
  it('marks down a department the candidate has never named', () => {
    expect(departmentFactor('People Operations Coordinator', OPS)).toBe(UNKNOWN_DEPARTMENT_FACTOR);
    expect(departmentFactor('Media Operations Coordinator', OPS)).toBe(UNKNOWN_DEPARTMENT_FACTOR);
  });

  it('compounds for each unknown department', () => {
    expect(departmentFactor('Legal Recruiting Onboarding and Operations Coordinator', OPS)).toBeCloseTo(
      UNKNOWN_DEPARTMENT_FACTOR ** 2,
    );
  });

  it('leaves a plain title alone', () => {
    expect(departmentFactor('Operations Coordinator', OPS)).toBe(1);
    expect(departmentFactor('Business Operations Coordinator', OPS)).toBe(1);
  });

  it('reads only the head of the title', () => {
    expect(departmentFactor('Program Manager, People Operations', ['Program Manager'])).toBe(1);
    expect(departmentFactor('Customer Success Manager (Digital Health & Pharmacy)', ['Customer Success Manager'])).toBe(1);
  });

  it('treats synonyms as one department', () => {
    expect(departmentFactor('People Operations Coordinator', ['HR Coordinator'])).toBe(1);
    expect(departmentFactor('Recruiting Coordinator', ['Talent Acquisition Partner'])).toBe(1);
  });

  it('counts a department named on the resume as known', () => {
    expect(departmentFactor('Payroll Specialist', ['Operations Coordinator', 'Payroll Clerk'])).toBe(1);
  });

  it('skips the penalty when the title also names a known department', () => {
    expect(departmentFactor('Event Marketing Specialist', ['Marketing Manager'])).toBe(1);
    expect(departmentFactor('Strategic Events Marketing Manager', ['Marketing Manager'])).toBe(1);
  });

  it('leaves a social worker’s clinical roles alone', () => {
    const social = ['Social Work Intern', 'Public Health Intern', 'Health Services Administrator'];
    expect(departmentFactor('Licensed Clinical Social Worker (LCSW) - Remote', social)).toBe(1);
    expect(departmentFactor('Home Health Medical Social Worker', social)).toBe(1);
  });

  it('reads past a leading bracket', () => {
    expect(departmentFactor('(Junior) Sales Operations Manager (m/f/d)', OPS)).toBe(UNKNOWN_DEPARTMENT_FACTOR);
  });

  it('does nothing without candidate titles', () => {
    expect(departmentFactor('People Operations Coordinator', [])).toBe(1);
  });
});

describe('titleFit with departments', () => {
  it('ranks the plain role above the department role for an operations candidate', () => {
    const plain = titleFit('Operations Coordinator', OPS, []);
    const people = titleFit('People Operations Coordinator', OPS, []);
    expect(plain).toBe(1);
    expect(people).toBeLessThan(plain * UNKNOWN_DEPARTMENT_FACTOR + 1e-9);
  });

  it('keeps a marketer’s event marketing roles where they were', () => {
    const targets = ['Marketing Manager', 'Event Marketing Specialist'];
    const fit = titleFit('Event Marketing Specialist', targets, []);
    expect(fit).toBe(1);
  });
});
