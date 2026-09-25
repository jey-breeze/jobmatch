import { describe, expect, it } from 'vitest';
import { MAX_DESCRIPTION_CHARS, companyFromTitle, htmlToText, interpretPage, type RawPage } from '../page-job';

function page(overrides: Partial<RawPage> = {}): RawPage {
  return {
    url: 'https://boards.example.com/acme/jobs/123',
    docTitle: 'Senior Product Manager - Acme | Careers',
    ogTitle: null,
    ogSiteName: null,
    h1: null,
    jsonLd: [],
    mainText: '',
    ...overrides,
  };
}

const POSTING = {
  '@context': 'https://schema.org',
  '@type': 'JobPosting',
  title: 'Senior Product Manager',
  hiringOrganization: { '@type': 'Organization', name: 'Acme Corp' },
  jobLocation: {
    '@type': 'Place',
    address: { addressLocality: 'Austin', addressRegion: 'TX', addressCountry: 'US' },
  },
  datePosted: '2026-09-01',
  employmentType: 'FULL_TIME',
  description: '<p>Lead the <b>payments</b> roadmap.</p><ul><li>Own pricing</li><li>Ship &amp; learn</li></ul>',
};

describe('interpretPage — structured data', () => {
  it('reads a JobPosting block', () => {
    const job = interpretPage(page({ jsonLd: [JSON.stringify(POSTING)] }));
    expect(job).toMatchObject({
      title: 'Senior Product Manager',
      company: 'Acme Corp',
      location: 'Austin, TX',
      datePosted: '2026-09-01',
      employmentType: 'full time',
      source: 'structured',
      looksLikeJob: true,
    });
    expect(job.description).toBe('Lead the payments roadmap.\n\n• Own pricing\n• Ship & learn');
  });

  it('finds a posting inside @graph and top-level arrays, skipping broken blocks', () => {
    const graph = { '@context': 'https://schema.org', '@graph': [{ '@type': 'WebPage' }, POSTING] };
    expect(interpretPage(page({ jsonLd: ['{ not json', JSON.stringify(graph)] })).title).toBe('Senior Product Manager');
    expect(interpretPage(page({ jsonLd: [JSON.stringify([{ '@type': 'BreadcrumbList' }, POSTING])] })).company).toBe(
      'Acme Corp',
    );
  });

  it('accepts @type arrays and a plain-string employer', () => {
    const job = interpretPage(
      page({ jsonLd: [JSON.stringify({ ...POSTING, '@type': ['JobPosting'], hiringOrganization: 'Globex' })] }),
    );
    expect(job.company).toBe('Globex');
  });

  it('labels remote roles and summarizes many locations', () => {
    const remote = interpretPage(
      page({ jsonLd: [JSON.stringify({ ...POSTING, jobLocationType: 'TELECOMMUTE', jobLocation: undefined })] }),
    );
    expect(remote.location).toBe('Remote');

    const many = interpretPage(
      page({
        jsonLd: [
          JSON.stringify({
            ...POSTING,
            jobLocation: ['Boston', 'Chicago', 'Denver'].map((city) => ({ address: { addressLocality: city } })),
          }),
        ],
      }),
    );
    expect(many.location).toBe('Boston + 2 more');
  });

  it('drops a spelled-out United States after a named place (Workday)', () => {
    const posting = {
      ...POSTING,
      jobLocation: {
        '@type': 'Place',
        address: { addressLocality: 'US, CA, Santa Clara', addressCountry: 'United States of America' },
      },
    };
    expect(interpretPage(page({ jsonLd: [JSON.stringify(posting)] })).location).toBe('US, CA, Santa Clara');
  });

  it('decodes a double-encoded HTML description', () => {
    const job = interpretPage(
      page({ jsonLd: [JSON.stringify({ ...POSTING, description: '&lt;p&gt;Build &amp;amp; ship&lt;/p&gt;' })] }),
    );
    expect(job.description).toBe('Build & ship');
  });

  it('falls back to page text when the posting has no description', () => {
    const job = interpretPage(page({ jsonLd: [JSON.stringify({ ...POSTING, description: '' })], mainText: 'Page body' }));
    expect(job.description).toBe('Page body');
  });
});

describe('interpretPage — page text fallback', () => {
  const jobText =
    'About the role. Responsibilities: own the roadmap. Qualifications: 5+ years of experience. Benefits and salary range listed. Apply now.';

  it('prefers og:title, then h1, then the document title', () => {
    expect(interpretPage(page({ ogTitle: 'OG Title', h1: 'H1' })).title).toBe('OG Title');
    expect(interpretPage(page({ h1: '  H1   Title ' })).title).toBe('H1 Title');
    expect(interpretPage(page()).title).toBe('Senior Product Manager - Acme | Careers');
  });

  it('uses og:site_name as the company and flags posting-like text', () => {
    const job = interpretPage(page({ ogSiteName: 'Acme Careers', mainText: jobText }));
    expect(job).toMatchObject({ company: 'Acme Careers', source: 'page', looksLikeJob: true, location: null });
  });

  it('does not call an ordinary page a job', () => {
    const job = interpretPage(page({ mainText: 'Our quarterly newsletter: product updates and a recipe.' }));
    expect(job.looksLikeJob).toBe(false);
  });

  it('caps a very long description', () => {
    const job = interpretPage(page({ mainText: 'x'.repeat(MAX_DESCRIPTION_CHARS + 500) }));
    expect(job.description.length).toBe(MAX_DESCRIPTION_CHARS + 1); // + the ellipsis
  });
});

describe('real-site shapes', () => {
  it('Greenhouse boards without JSON-LD: employer from the tab title, clutter trimmed', () => {
    const title = 'Furniture Project/Installation Manager - #925';
    const body = [
      'Back to jobs',
      'New',
      title,
      'Washington, District of Columbia, United States',
      'Apply',
      '',
      'Coordinate complex furniture installation projects from start to finish. Responsibilities include vendor management and quality control.',
      'Required Qualifications: 5+ years of experience as a project manager. Benefits and salary discussed at offer.',
      '',
      'Create a Job Alert',
      'Interested in building your career at Allen Integrated Solutions?',
      'First Name*',
      'Submit application',
    ].join('\n');
    const job = interpretPage(
      page({
        docTitle: `Job Application for ${title} at Allen Integrated Solutions`,
        ogTitle: title,
        mainText: body,
      }),
    );
    expect(job.company).toBe('Allen Integrated Solutions');
    expect(job.description.startsWith('Washington, District of Columbia')).toBe(true);
    expect(job.description).not.toContain('Back to jobs');
    expect(job.description).not.toContain('First Name');
    expect(job.description).not.toContain('Create a Job Alert');
    expect(job.looksLikeJob).toBe(true);
  });

  it('USAJOBS-style thin structured description: uses the fuller page text', () => {
    const duties = `Duties\n${'Manage program operations and budgets across campuses. '.repeat(40)}`;
    const job = interpretPage(
      page({
        jsonLd: [JSON.stringify({ ...POSTING, description: '<b>Summary only.</b>' })],
        mainText: `Senior Product Manager\nAgency\n${duties}`,
      }),
    );
    expect(job.source).toBe('structured');
    expect(job.description.startsWith('Agency\nDuties')).toBe(true);
    expect(job.company).toBe('Acme Corp'); // structured fields still win
  });

  it('keeps a substantial structured description even when the page is longer', () => {
    const long = `<p>${'Real posting content. '.repeat(80)}</p>`;
    const job = interpretPage(
      page({ jsonLd: [JSON.stringify({ ...POSTING, description: long })], mainText: 'x '.repeat(5000) }),
    );
    expect(job.description.startsWith('Real posting content.')).toBe(true);
  });
});

describe('companyFromTitle', () => {
  it('reads the common tab-title patterns', () => {
    expect(companyFromTitle('Job Application for PM at Acme', 'PM')).toBe('Acme');
    expect(companyFromTitle('Manager at Scale at Acme Corp', 'Manager at Scale')).toBe('Acme Corp');
    expect(companyFromTitle('Event Specialist @ Halter', 'Event Specialist')).toBe('Halter');
    expect(companyFromTitle('Meds - Packaging Materials Prep Associate', 'Packaging Materials Prep Associate')).toBe(
      'Meds',
    );
    expect(companyFromTitle('Data Scientist | Globex', 'Data Scientist')).toBe('Globex');
  });

  it('refuses to guess when the title does not anchor a split', () => {
    expect(companyFromTitle('Careers - Openings - Apply', 'Data Scientist')).toBeNull();
    expect(companyFromTitle('', 'PM')).toBeNull();
  });
});

describe('htmlToText', () => {
  it('handles breaks, entities, numeric codes, and scripts', () => {
    expect(htmlToText('One<br>Two&nbsp;&#8211;&#x2014; three<script>alert(1)</script>')).toBe('One\nTwo –— three');
  });
});

describe('structured data left over from the previous posting', () => {
  // Captured live 2026-09-25 on jobs.ashbyhq.com/roadrunner: opened Customer
  // Success Manager, went back to the board and opened Solutions Architect
  // without a reload. The head still held the first posting.
  const LEFTOVER = JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'JobPosting',
    title: 'Customer Success Manager',
    hiringOrganization: { '@type': 'Organization', name: 'Roadrunner' },
    description: '<p>About us At Roadrunner, we’re replacing the broken CPQ software…</p>',
    identifier: { '@type': 'PropertyValue', value: 'a4819b95-cc2f-42ee-b686-d915ab6e9610' },
  });
  const SPA_PAGE = {
    url: 'https://jobs.ashbyhq.com/roadrunner/c6deb47b-9074-47e7-855f-8490f48d7f05',
    docTitle: 'Solutions Architect @ Roadrunner',
    ogTitle: 'Customer Success Manager',
    ogSiteName: null,
    h1: 'Solutions Architect',
    jsonLd: [LEFTOVER],
    mainText: `Solutions Architect\nLocation Remote\nAbout the role You will design Roadrunner deployments with customers. ${'Requirements and responsibilities. '.repeat(20)}`,
  };

  it('reads the page on screen, not the posting before it', () => {
    const job = interpretPage(page(SPA_PAGE));
    expect(job.source).toBe('page');
    expect(job.title).toBe('Solutions Architect');
    expect(job.company).toBe('Roadrunner');
    expect(job.description).toContain('design Roadrunner deployments');
    expect(job.description).not.toContain('CPQ');
  });

  it('still trusts structured data whose title the page shows', () => {
    const job = interpretPage(
      page({ ...SPA_PAGE, docTitle: 'Customer Success Manager @ Roadrunner', h1: 'Customer Success Manager', mainText: 'Customer Success Manager\nAbout us…' }),
    );
    expect(job.source).toBe('structured');
    expect(job.title).toBe('Customer Success Manager');
  });

  it('trusts it when the heading is a shorter form of its title', () => {
    const posting = JSON.stringify({ '@type': 'JobPosting', title: 'Software Engineer II, Payments (Remote)', description: 'Build payments.' });
    const job = interpretPage(page({ jsonLd: [posting], h1: 'Software Engineer II', docTitle: 'Careers', mainText: 'Build payments.' }));
    expect(job.source).toBe('structured');
    expect(job.title).toBe('Software Engineer II, Payments (Remote)');
  });

  it('matches regardless of case and punctuation', () => {
    const posting = JSON.stringify({ '@type': 'JobPosting', title: 'Sr. Engineer - Platform', description: 'Build.' });
    const job = interpretPage(page({ jsonLd: [posting], h1: null, docTitle: 'Jobs', mainText: 'SR ENGINEER PLATFORM\nBuild.' }));
    expect(job.source).toBe('structured');
  });

  it('trusts structured data when the page shows nothing to compare it with', () => {
    // No heading and no readable text: nothing contradicts the posting.
    const job = interpretPage(
      page({ jsonLd: [LEFTOVER], h1: null, docTitle: 'Job Application for Senior Product Manager at Acme', mainText: '' }),
    );
    expect(job.source).toBe('structured');
    expect(job.title).toBe('Customer Success Manager');
  });
});
