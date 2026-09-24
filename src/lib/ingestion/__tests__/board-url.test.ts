import { describe, expect, it } from 'vitest';
import { boardFromUrl } from '../board-url';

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
    expect(boardFromUrl('https://nvidia.wd5.myworkdayjobs.com/NVIDIAExternalCareerSite/job/x/y')).toBeNull();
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
