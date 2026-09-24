import { describe, expect, it } from 'vitest';
import { pageKey } from '../saved';

describe('pageKey', () => {
  it("treats a posting's application form as the posting", () => {
    expect(pageKey('https://jobs.lever.co/meds/da49afd7/apply')).toBe(pageKey('https://jobs.lever.co/meds/da49afd7'));
    expect(pageKey('https://jobs.ashbyhq.com/halter/478dfe15/application')).toBe(pageKey('https://jobs.ashbyhq.com/halter/478dfe15'));
    expect(pageKey('https://nvidia.wd5.myworkdayjobs.com/Site/job/US-CA/Analyst_JR1/apply/applyManually')).toBe(
      pageKey('https://nvidia.wd5.myworkdayjobs.com/Site/job/US-CA/Analyst_JR1'),
    );
  });

  it('ignores the fragment but keeps the query that identifies a job', () => {
    expect(pageKey('https://acme.com/careers?gh_jid=42#app')).toBe('https://acme.com/careers?gh_jid=42');
    expect(pageKey('https://acme.com/careers?gh_jid=42')).not.toBe(pageKey('https://acme.com/careers?gh_jid=43'));
  });

  it('leaves other pages alone', () => {
    expect(pageKey('https://job-boards.greenhouse.io/acme/jobs/123')).toBe('https://job-boards.greenhouse.io/acme/jobs/123');
    expect(pageKey('not a url')).toBe('not a url');
  });
});
