import { describe, expect, it } from 'vitest';
import { ANY_SITE, isScriptable, JOB_SITES, matchesSites } from '../sites';

describe('JOB_SITES', () => {
  it('covers the platforms where postings and applications live', () => {
    for (const url of [
      'https://job-boards.greenhouse.io/daybreakhealth/jobs/123',
      'https://boards.greenhouse.io/acme/jobs/1',
      'https://jobs.lever.co/acme/abc',
      'https://jobs.ashbyhq.com/acme/abc',
      'https://acme.wd5.myworkdayjobs.com/en-US/careers/job/123',
      'https://www.linkedin.com/jobs/view/123',
      'https://www.indeed.com/viewjob?jk=1',
      'https://jobs.smartrecruiters.com/Acme/1',
      'https://apply.workable.com/acme/j/1',
      'https://www.usajobs.gov/job/123',
    ]) {
      expect(matchesSites(url, JOB_SITES), url).toBe(true);
    }
  });

  it('leaves out the personal side of HR suites and everything else', () => {
    for (const url of [
      'https://wd5.myworkday.com/acme/d/home.htm', // Workday's employee app: payroll
      'https://workforcenow.adp.com/', // ADP payroll
      'https://mail.google.com/mail/u/0/',
      'https://www.bankofamerica.com/',
      'https://careers.acme.com/jobs/1', // a company's own site needs the in-panel grant
    ]) {
      expect(matchesSites(url, JOB_SITES), url).toBe(false);
    }
  });

  it('lists only https patterns of the two supported shapes', () => {
    for (const pattern of JOB_SITES) expect(pattern).toMatch(/^https:\/\/(\*\.)?[a-z0-9.-]+\/\*$/);
  });

  it('is not fooled by look-alike hosts', () => {
    expect(matchesSites('https://greenhouse.io.evil.example/jobs', JOB_SITES)).toBe(false);
    expect(matchesSites('https://notgreenhouse.io/jobs', JOB_SITES)).toBe(false);
    expect(matchesSites('http://boards.greenhouse.io/acme', JOB_SITES)).toBe(false);
  });
});

describe('ANY_SITE', () => {
  it('matches any https page', () => {
    expect(matchesSites('https://careers.acme.com/jobs/1', ANY_SITE)).toBe(true);
    expect(matchesSites('http://careers.acme.com/jobs/1', ANY_SITE)).toBe(false);
  });
});

describe('isScriptable', () => {
  it('refuses browser pages and the web stores', () => {
    expect(isScriptable('chrome://extensions')).toBe(false);
    expect(isScriptable('https://chromewebstore.google.com/detail/x')).toBe(false);
    expect(isScriptable('https://chrome.google.com/webstore/detail/x')).toBe(false);
    expect(isScriptable('https://microsoftedge.microsoft.com/addons/detail/x')).toBe(false);
    expect(isScriptable(undefined)).toBe(false);
  });

  it('allows ordinary pages', () => {
    expect(isScriptable('https://jobs.lever.co/acme/abc')).toBe(true);
    expect(isScriptable('http://localhost:3000/feed')).toBe(true);
  });
});
