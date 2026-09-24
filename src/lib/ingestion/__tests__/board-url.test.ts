import { describe, expect, it } from 'vitest';
import { boardFromUrl, workdayBoardSlug, workdaySiteFromSlug, workdaySiteFromUrl } from '../board-url';

describe('boardFromUrl', () => {
  it('reads the board from Greenhouse, Lever and Ashby postings', () => {
    expect(boardFromUrl('https://job-boards.greenhouse.io/allenintegratedsolutions/jobs/8002339003')).toEqual({
      platform: 'greenhouse',
      slug: 'allenintegratedsolutions',
    });
    expect(boardFromUrl('https://boards.greenhouse.io/embed/job_app?for=Stripe&token=123')).toEqual({
      platform: 'greenhouse',
      slug: 'stripe',
    });
    expect(boardFromUrl('https://jobs.lever.co/meds/da49afd7-a985-4a92-aed3-97502baaa000?lever-source=x')).toEqual({
      platform: 'lever',
      slug: 'meds',
    });
    expect(boardFromUrl('https://jobs.ashbyhq.com/halter/478dfe15')).toEqual({ platform: 'ashby', slug: 'halter' });
  });

  it('says nothing for hosts discovery cannot import', () => {
    expect(boardFromUrl('https://acme.com/careers?gh_jid=42')).toBeNull();
    expect(boardFromUrl('https://www.linkedin.com/jobs/view/1')).toBeNull();
    expect(boardFromUrl('https://jobs.lever.co.evil.com/acme/1')).toBeNull();
    expect(boardFromUrl('not a url')).toBeNull();
  });

  it('refuses slugs that are not board names', () => {
    expect(boardFromUrl('https://jobs.lever.co/robots.txt')).toBeNull();
    expect(boardFromUrl('https://job-boards.greenhouse.io/embed/job_app')).toBeNull();
    expect(boardFromUrl('https://jobs.lever.co/')).toBeNull();
  });
});

describe('Workday boards', () => {
  const split = 'https://nvidia.wd5.myworkdayjobs.com/en-US/NVIDIAExternalCareerSite/details/Software-QA-Engineer_JR2026242';

  it('reads the site from any page on it', () => {
    expect(workdaySiteFromUrl(split)).toEqual({
      host: 'nvidia.wd5.myworkdayjobs.com',
      tenant: 'nvidia',
      wd: 'wd5',
      site: 'NVIDIAExternalCareerSite',
      rest: ['details', 'Software-QA-Engineer_JR2026242'],
    });
    expect(workdaySiteFromUrl('https://salesforce.wd12.myworkdayjobs.com/External_Career_Site')?.site).toBe(
      'External_Career_Site',
    );
    expect(workdaySiteFromUrl('http://nvidia.wd5.myworkdayjobs.com/Site')).toBeNull();
    expect(workdaySiteFromUrl('https://nvidia.wd5.myworkdayjobs.com/')).toBeNull();
    expect(workdaySiteFromUrl('https://nvidia.wd5.myworkdayjobs.com.evil.com/Site')).toBeNull();
  });

  it('keys a board as tenant/wdN/site, lowercased, and back', () => {
    expect(boardFromUrl(split)).toEqual({ platform: 'workday', slug: 'nvidia/wd5/nvidiaexternalcareersite' });
    expect(workdayBoardSlug({ tenant: 'adobe', wd: 'wd5', site: 'external_experienced' })).toBe(
      'adobe/wd5/external_experienced',
    );
    expect(workdaySiteFromSlug('nvidia/wd5/nvidiaexternalcareersite')).toEqual({
      tenant: 'nvidia',
      wd: 'wd5',
      site: 'nvidiaexternalcareersite',
      siteUrl: 'https://nvidia.wd5.myworkdayjobs.com/nvidiaexternalcareersite',
    });
    expect(workdaySiteFromSlug('nvidia')).toBeNull();
    expect(workdaySiteFromSlug('nvidia/wd5/../x')).toBeNull();
  });
});
