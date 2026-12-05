import { describe, expect, it } from 'vitest';
import { interpretPage, linkedInDescription, linkedInLocation, linkedInTitle, type RawPage } from '../page-job';
import { canonicalJobUrl } from '@/lib/ingestion/page-to-job';

/**
 * LinkedIn signed in, as found on 2026-11-29: the recommendations view, with
 * the results list on the left and the posting in a pane on the right, and no
 * JobPosting data. The text follows the order the page shows it in.
 */
const SEARCH_VIEW_TEXT = [
  'Jobs based on your preferences',
  'Customer Success Specialist or Customer Success Manager, on-site or hybrid or remote in San Francisco Bay Area',
  '99+ results',
  'How promoted jobs are ranked',
  'Implementation Manager',
  'Acme Health',
  'San Francisco, CA (Hybrid)',
  'Client Success Manager- Mid Market',
  'Hinge Health',
  'United States (Remote)',
  'Hinge Health',
  'Client Success Manager- Mid Market',
  'United States · Reposted 4 days ago · Over 100 people clicked apply',
  'Promoted by hirer · Responses managed off LinkedIn',
  '$76.6K/yr - $139.1K/yr',
  'Remote',
  'Full-time',
  'Apply',
  'Save',
  'Your profile and resume match the required qualifications well',
  'Show match details',
  'BETA • Is this information helpful?',
  'Get personalized tips to stand out to hirers',
  'People you can reach out to',
  'About the job',
  'The Opportunity',
  '',
  'In this fast paced client-facing role, you will own day-to-day relationships with our employer clients and ensure they are maximizing the benefits from the Hinge Health programs.',
  '',
  'What You’ll Accomplish',
  '• Own a book of mid-market employer clients',
  '… more',
  'Benefits found in job post',
  '401(k)',
  'Job search faster with Premium',
  'About the company',
  'Hinge Health',
  '187,572 followers',
].join('\n');

function linkedIn(overrides: Partial<RawPage> = {}): RawPage {
  return {
    url: 'https://www.linkedin.com/jobs/collections/recommended/?currentJobId=4312345678&origin=JOBS_HOME',
    docTitle: '(3) Client Success Manager- Mid Market | Hinge Health | LinkedIn',
    ogTitle: null,
    ogSiteName: null,
    h1: null,
    jsonLd: [],
    mainText: SEARCH_VIEW_TEXT,
    ...overrides,
  };
}

describe('LinkedIn, signed in', () => {
  it('reads the posting pane, not the results list or the tab name', () => {
    const job = interpretPage(linkedIn());
    expect(job).toMatchObject({
      title: 'Client Success Manager- Mid Market',
      company: 'Hinge Health',
      location: 'Remote · United States',
      source: 'page',
      looksLikeJob: true,
    });
    expect(job.description.startsWith('The Opportunity')).toBe(true);
    expect(job.description).toContain('Own a book of mid-market employer clients');
    expect(job.description).not.toMatch(/99\+ results|Premium|About the company|more$/);
  });

  it('splits the tab title into the job and the employer', () => {
    expect(linkedInTitle('Client Success Manager- Mid Market | Hinge Health | LinkedIn')).toEqual({
      title: 'Client Success Manager- Mid Market',
      company: 'Hinge Health',
    });
    expect(linkedInTitle('(12) Engineer | Platform | Acme | LinkedIn')).toEqual({
      title: 'Engineer | Platform',
      company: 'Acme',
    });
    expect(linkedInTitle('Jobs | LinkedIn')).toBeNull();
    expect(linkedInTitle('LinkedIn')).toBeNull();
  });

  it('finds no description without the About the job heading', () => {
    expect(linkedInDescription('Jobs based on your preferences\n99+ results')).toBeNull();
  });

  it('takes the location from the line under the title, skipping a line that is only timing', () => {
    expect(linkedInLocation('Acme\nEngineer\nAustin, TX · 2 days ago\nAbout the job\nBuild things', 'Engineer')).toBe(
      'Austin, TX',
    );
    expect(linkedInLocation('Acme\nEngineer\nReposted 2 days ago\nAbout the job\nBuild things', 'Engineer')).toBeNull();
  });

  it('falls back to the plain page reading when no job is open', () => {
    const job = interpretPage(linkedIn({ docTitle: 'Jobs | LinkedIn', mainText: 'Jobs based on your preferences\n99+ results' }));
    expect(job.title).toBe('Jobs | LinkedIn');
    expect(job.looksLikeJob).toBe(false);
  });

  it('still prefers JobPosting data when LinkedIn provides it', () => {
    const posting = {
      '@type': 'JobPosting',
      title: 'Client Success Manager- Mid Market',
      hiringOrganization: { name: 'Hinge Health' },
      description: '<p>Full posting.</p>',
    };
    expect(interpretPage(linkedIn({ jsonLd: [JSON.stringify(posting)] })).source).toBe('structured');
  });
});

describe('canonicalJobUrl on LinkedIn', () => {
  it('turns every address of a posting into its own page', () => {
    const own = 'https://www.linkedin.com/jobs/view/4312345678';
    expect(
      canonicalJobUrl('https://www.linkedin.com/jobs/collections/recommended/?currentJobId=4312345678&origin=JOBS_HOME'),
    ).toBe(own);
    expect(canonicalJobUrl('https://www.linkedin.com/jobs/search/?currentJobId=4312345678&keywords=csm&start=25')).toBe(own);
    expect(canonicalJobUrl('https://www.linkedin.com/jobs/view/4312345678/?trk=public_jobs&refId=abc')).toBe(own);
    expect(canonicalJobUrl('https://www.linkedin.com/jobs/view/client-success-manager-at-hinge-health-4312345678')).toBe(own);
  });

  it('leaves LinkedIn pages that are not a posting alone', () => {
    expect(canonicalJobUrl('https://www.linkedin.com/jobs/search/?keywords=csm')).toBe(
      'https://www.linkedin.com/jobs/search?keywords=csm',
    );
    expect(canonicalJobUrl('https://www.linkedin.com/in/someone/')).toBe('https://www.linkedin.com/in/someone');
  });
});
