import { describe, expect, it } from 'vitest';
import { cleanResumeTitle, cleanResumeTitles } from '../titles';

describe('cleanResumeTitle', () => {
  it('strips the date ranges resumes put after a title', () => {
    // The titles one account was onboarded with on 2026-11-07.
    expect(cleanResumeTitle('Project Manager 12/2014 – 08/2016')).toBe('Project Manager');
    expect(cleanResumeTitle('Chief Procurement Specialist 06/2012 – 07/2013')).toBe('Chief Procurement Specialist');
    expect(cleanResumeTitle('Restoration specialist 03/2004 – 01/2007')).toBe('Restoration specialist');
  });

  it('handles other date styles', () => {
    expect(cleanResumeTitle('Operations Coordinator (2019 - 2021)')).toBe('Operations Coordinator');
    expect(cleanResumeTitle('Account Manager, Jan 2020 to Present')).toBe('Account Manager');
    expect(cleanResumeTitle('Account Manager January 2020 — Current')).toBe('Account Manager');
    expect(cleanResumeTitle('Analyst | 2018')).toBe('Analyst');
    expect(cleanResumeTitle('Program Lead since 2022')).toBe('Program Lead');
  });

  it('drops lines that are credentials, not jobs', () => {
    expect(cleanResumeTitle('Certificate of Achievement: Course "JavaScript Specialist"')).toBeNull();
    expect(cleanResumeTitle('Bachelor of Science in Biology')).toBeNull();
    expect(cleanResumeTitle("Master's Degree in Public Health")).toBeNull();
    expect(cleanResumeTitle('Course: Advanced Excel')).toBeNull();
    expect(cleanResumeTitle("Dean's List")).toBeNull();
  });

  it('keeps real titles that happen to contain those words', () => {
    expect(cleanResumeTitle('Golf Course Superintendent')).toBe('Golf Course Superintendent');
    expect(cleanResumeTitle('Scrum Master')).toBe('Scrum Master');
    expect(cleanResumeTitle('Marketing Manager')).toBe('Marketing Manager');
    expect(cleanResumeTitle('Marketing 2024 Campaign Lead')).toBe('Marketing Campaign Lead');
    expect(cleanResumeTitle('Web 2.0 Developer')).toBe('Web 2.0 Developer');
  });

  it('refuses empty, date-only or overlong lines', () => {
    expect(cleanResumeTitle('')).toBeNull();
    expect(cleanResumeTitle('2014 - 2016')).toBeNull();
    expect(cleanResumeTitle('x'.repeat(81))).toBeNull();
  });
});

describe('cleanResumeTitles', () => {
  it('cleans, drops and dedupes in order', () => {
    expect(
      cleanResumeTitles([
        'Project Manager 12/2014 – 08/2016',
        'Project Coordinator 01/2007 – 11/2007',
        'Certificate of Achievement: Course "JavaScript Specialist"',
        'project manager 2017 - 2019',
      ]),
    ).toEqual(['Project Manager', 'Project Coordinator']);
  });
});
