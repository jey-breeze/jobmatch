import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { RawPage } from '@/lib/ext/page-job';

const structuredMock = vi.fn();
vi.mock('@/lib/llm', () => ({ structured: (...args: unknown[]) => structuredMock(...args) }));

const { canonicalJobUrl, captureEditsSchema, captureJob, companyFromUrl, pageToIngestedJob, rawPageSchema, urlLookupVariants } =
  await import('../capture');

const LONG_BODY =
  'About the role\nYou will own our pricing strategy.\n\nResponsibilities\n• Build models\n• Present to leadership\n\nQualifications\n• 3+ years of experience in finance\n\nSalary: $120,000 - $150,000 per year\n\nFull-time. Apply below.';

function raw(overrides: Partial<RawPage> = {}): RawPage {
  return {
    url: 'https://jobs.lever.co/acme/1234-abcd?lever-source=LinkedIn',
    docTitle: 'Acme - Pricing Analyst',
    ogTitle: null,
    ogSiteName: null,
    h1: 'Pricing Analyst',
    jsonLd: [],
    mainText: `Pricing Analyst\n${LONG_BODY}`,
    ...overrides,
  };
}

function jsonLdPosting(extra: Record<string, unknown> = {}): string {
  return JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'JobPosting',
    title: 'Senior Pricing Analyst',
    hiringOrganization: { '@type': 'Organization', name: 'Acme Corp' },
    jobLocation: { '@type': 'Place', address: { addressLocality: 'Denver', addressRegion: 'CO' } },
    datePosted: '2026-09-01',
    description: `<p>${LONG_BODY.replace(/\n/g, '</p><p>')}</p>`.repeat(3),
    ...extra,
  });
}

beforeEach(() => {
  structuredMock.mockReset();
});

describe('canonicalJobUrl', () => {
  it('drops tracking params, the fragment and a trailing slash', () => {
    expect(
      canonicalJobUrl('https://Jobs.Lever.co/acme/1234/?utm_source=x&lever-source=LinkedIn&gh_src=abc#apply'),
    ).toBe('https://jobs.lever.co/acme/1234');
  });

  it('keeps parameters that identify the job', () => {
    expect(canonicalJobUrl('https://acme.com/careers?gh_jid=42&utm_medium=email')).toBe(
      'https://acme.com/careers?gh_jid=42',
    );
    // LinkedIn's id goes further: the link becomes the posting's own page.
    expect(canonicalJobUrl('https://www.linkedin.com/jobs/search/?currentJobId=99&trk=abc')).toBe(
      'https://www.linkedin.com/jobs/view/99',
    );
  });

  it('rejects anything that is not a web page', () => {
    expect(canonicalJobUrl('chrome://extensions')).toBeNull();
    expect(canonicalJobUrl('file:///Users/me/job.html')).toBeNull();
    expect(canonicalJobUrl('not a url')).toBeNull();
  });
});

describe('urlLookupVariants', () => {
  it('covers the explicit default port feeds store (USAJOBS)', () => {
    const canonical = canonicalJobUrl('https://www.usajobs.gov:443/job/884049500');
    expect(canonical).toBe('https://www.usajobs.gov/job/884049500');
    expect(urlLookupVariants(canonical ?? '')).toEqual([
      'https://www.usajobs.gov/job/884049500',
      'https://www.usajobs.gov/job/884049500/',
      'https://www.usajobs.gov:443/job/884049500',
      'https://www.usajobs.gov:443/job/884049500/',
    ]);
  });

  it('keeps the query, skips the slash form when there is one, and adds the page URL', () => {
    expect(
      urlLookupVariants('https://acme.com/careers?gh_jid=42', 'https://acme.com/careers?gh_jid=42&utm_source=x'),
    ).toEqual([
      'https://acme.com/careers?gh_jid=42',
      'https://acme.com:443/careers?gh_jid=42',
      'https://acme.com/careers?gh_jid=42&utm_source=x',
    ]);
  });
});

describe('companyFromUrl', () => {
  it('reads the employer slug from ATS paths', () => {
    expect(companyFromUrl('https://jobs.lever.co/acme-corp/1234')).toBe('Acme Corp');
    expect(companyFromUrl('https://job-boards.greenhouse.io/stripe/jobs/555')).toBe('Stripe');
    expect(companyFromUrl('https://jobs.ashbyhq.com/notion/abc')).toBe('Notion');
  });

  it('reads the employer from Workday subdomains and career sites', () => {
    expect(companyFromUrl('https://nvidia.wd5.myworkdayjobs.com/en-US/External/job/123')).toBe('Nvidia');
    expect(companyFromUrl('https://careers.acme.com/jobs/1')).toBe('Acme');
    expect(companyFromUrl('https://jobs.acme.co.uk/role/1')).toBe('Acme');
  });

  it('says nothing for boards that host many employers', () => {
    expect(companyFromUrl('https://www.linkedin.com/jobs/view/1')).toBeNull();
    expect(companyFromUrl('https://www.usajobs.gov/job/123')).toBeNull();
    expect(companyFromUrl('https://www.indeed.com/viewjob?jk=1')).toBeNull();
  });
});

describe('pageToIngestedJob', () => {
  const page = {
    url: 'https://careers.acme.com/jobs/77/?utm_source=google',
    title: 'Pricing Analyst',
    company: 'Acme Corp',
    location: 'Remote · United States',
    description: LONG_BODY,
    datePosted: '2026-09-01',
    employmentType: 'full time',
    source: 'structured' as const,
    looksLikeJob: true,
  };

  it('builds an extension job normalized like a feed job', () => {
    const result = pageToIngestedJob(page);
    if (!result.ok) throw new Error(result.message);
    const { job } = result;
    expect(job).toMatchObject({
      source_type: 'extension',
      source_name: 'careers.acme.com',
      external_id: 'https://careers.acme.com/jobs/77',
      url: 'https://careers.acme.com/jobs/77',
      title: 'Pricing Analyst',
      company: 'Acme Corp',
      location: 'Remote · United States',
      remote_mode: 'remote',
      salary_min: 120000,
      salary_max: 150000,
      salary_period: 'year',
      posted_at: '2026-09-01T00:00:00.000Z',
    });
    // Collapsed to one line, like every adapter's description.
    expect(job.description).not.toContain('\n');
    expect(job.description).toContain('pricing strategy');
  });

  it('prefers refined fields and falls back to the URL for the employer', () => {
    const result = pageToIngestedJob(
      { ...page, company: null, location: null },
      { title: 'Senior Pricing Analyst', company: null, location: 'Austin, TX' },
    );
    if (!result.ok) throw new Error(result.message);
    expect(result.job.title).toBe('Senior Pricing Analyst');
    expect(result.job.company).toBe('Acme');
    expect(result.job.location).toBe('Austin, TX');
  });

  it("never takes a job board's name for the employer", () => {
    const board = { ...page, url: 'https://www.usajobs.gov:443/job/884049500', company: 'USAJOBS' };
    expect(pageToIngestedJob(board)).toMatchObject({ ok: false, reason: 'no_company' });
    const refined = pageToIngestedJob(board, { title: null, company: 'U.S. Army Corps of Engineers', location: null });
    expect(refined.ok && refined.job).toMatchObject({
      company: 'U.S. Army Corps of Engineers',
      source_name: 'usajobs.gov',
      url: 'https://www.usajobs.gov/job/884049500',
    });
    expect(
      pageToIngestedJob({ ...page, company: 'LinkedIn', url: 'https://www.linkedin.com/jobs/view/1' }),
    ).toMatchObject({ ok: false, reason: 'no_company' });
  });

  it('ignores an unreadable posted date', () => {
    const result = pageToIngestedJob({ ...page, datePosted: 'last Tuesday' });
    expect(result.ok && result.job.posted_at).toBeNull();
  });

  it('refuses pages it cannot turn into a job', () => {
    expect(pageToIngestedJob({ ...page, url: 'chrome://newtab' })).toMatchObject({ ok: false, reason: 'bad_url' });
    expect(pageToIngestedJob({ ...page, title: '  ' })).toMatchObject({ ok: false, reason: 'no_title' });
    expect(
      pageToIngestedJob({ ...page, company: null, url: 'https://www.linkedin.com/jobs/view/1' }),
    ).toMatchObject({ ok: false, reason: 'no_company' });
  });
});

describe('captureJob', () => {
  it('uses structured data as is and never claims an LLM call', async () => {
    const claim = vi.fn(async () => true);
    const result = await captureJob(raw({ jsonLd: [jsonLdPosting()] }), claim);
    expect(claim).not.toHaveBeenCalled();
    expect(structuredMock).not.toHaveBeenCalled();
    expect(result).toMatchObject({
      ok: true,
      extraction: 'structured',
      looksLikeJob: true,
      job: { title: 'Senior Pricing Analyst', company: 'Acme Corp', location: 'Denver, CO' },
    });
  });

  it('reads page text without the LLM when no call is granted', async () => {
    const result = await captureJob(raw(), async () => false);
    expect(structuredMock).not.toHaveBeenCalled();
    expect(result).toMatchObject({
      ok: true,
      extraction: 'page',
      looksLikeJob: true,
      job: { title: 'Pricing Analyst', company: 'Acme' },
    });
  });

  it('refines page text with the LLM when a call is granted', async () => {
    structuredMock.mockResolvedValue({
      is_job_posting: true,
      title: 'Pricing Analyst II',
      company: 'Acme Corporation',
      location: 'Denver, CO',
    });
    const result = await captureJob(raw(), async () => true);
    expect(structuredMock).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({
      ok: true,
      extraction: 'page+llm',
      job: { title: 'Pricing Analyst II', company: 'Acme Corporation', location: 'Denver, CO' },
    });
  });

  it("takes the LLM's word on whether the page is a posting", async () => {
    structuredMock.mockResolvedValue({ is_job_posting: false, title: 'Careers', company: 'Acme', location: null });
    const result = await captureJob(raw(), async () => true);
    expect(result).toMatchObject({ ok: true, looksLikeJob: false });
  });

  it('falls back to the page reading when the LLM call fails', async () => {
    structuredMock.mockResolvedValue(null);
    const result = await captureJob(raw(), async () => true);
    expect(result).toMatchObject({ ok: true, extraction: 'page', job: { title: 'Pricing Analyst' } });
  });
});

describe('captureJob with the person\'s own fields', () => {
  it('takes a corrected title and company over the reading, with no LLM call', async () => {
    const claim = vi.fn(async () => true);
    const result = await captureJob(raw(), claim, fetch, { title: 'Senior Pricing Analyst', company: 'Acme Holdings' });
    expect(claim).not.toHaveBeenCalled();
    expect(result).toMatchObject({
      ok: true,
      looksLikeJob: true,
      job: { title: 'Senior Pricing Analyst', company: 'Acme Holdings' },
    });
  });

  it('wins over structured data too, and a cleared location removes it', async () => {
    const result = await captureJob(raw({ jsonLd: [jsonLdPosting()] }), async () => false, fetch, {
      company: 'Acme Corp Labs',
      location: null,
    });
    expect(result).toMatchObject({
      ok: true,
      extraction: 'structured',
      job: { title: 'Senior Pricing Analyst', company: 'Acme Corp Labs', location: null },
    });
  });

  it("wins over the LLM's reading when only some fields were corrected", async () => {
    structuredMock.mockResolvedValue({ is_job_posting: false, title: 'Careers', company: 'Getaleph', location: null });
    const result = await captureJob(raw(), async () => true, fetch, { title: 'Engagement Associate' });
    expect(result).toMatchObject({
      ok: true,
      extraction: 'page+llm',
      looksLikeJob: true,
      job: { title: 'Engagement Associate', company: 'Getaleph' },
    });
  });

  it('saves a job added by hand: a page built from the form', async () => {
    const manual = raw({
      url: 'https://acme.example/jobs/77',
      docTitle: 'Pricing Analyst',
      h1: 'Pricing Analyst',
      mainText: LONG_BODY,
    });
    const result = await captureJob(manual, async () => true, fetch, {
      title: 'Pricing Analyst',
      company: 'Acme',
      location: 'Denver, CO',
    });
    expect(structuredMock).not.toHaveBeenCalled();
    expect(result).toMatchObject({
      ok: true,
      looksLikeJob: true,
      job: { title: 'Pricing Analyst', company: 'Acme', location: 'Denver, CO', url: 'https://acme.example/jobs/77' },
    });
  });

  it('takes typed pay over what the description says', async () => {
    const result = await captureJob(raw(), async () => false, fetch, {
      title: 'Pricing Analyst',
      company: 'Acme',
      salary: '$140k – $160k',
    });
    expect(result).toMatchObject({
      ok: true,
      job: { salary_min: 140000, salary_max: 160000, salary_currency: 'USD', salary_period: 'year' },
    });
  });

  it('refuses pay it cannot read, rather than dropping it', async () => {
    const result = await captureJob(raw(), async () => false, fetch, { title: 'Pricing Analyst', company: 'Acme', salary: 'competitive' });
    expect(result).toMatchObject({ ok: false, reason: 'bad_salary' });
  });

  it('uses a pasted description, and reads its pay when none was typed', async () => {
    const result = await captureJob(raw({ mainText: 'Careers' }), async () => false, fetch, {
      title: 'Pricing Analyst',
      company: 'Acme',
      description: LONG_BODY,
    });
    expect(result).toMatchObject({ ok: true, job: { salary_min: 120000, salary_max: 150000 } });
    if (result.ok) expect(result.job.description).toContain('own our pricing strategy');
  });

  it('bounds and trims what it accepts', () => {
    expect(captureEditsSchema.parse({ title: '  Analyst  ', location: null })).toEqual({ title: 'Analyst', location: null });
    expect(captureEditsSchema.safeParse({ title: 'x'.repeat(301) }).success).toBe(false);
  });
});

describe('rawPageSchema', () => {
  it('accepts what the collector sends', () => {
    expect(rawPageSchema.safeParse(raw({ jsonLd: [jsonLdPosting()] })).success).toBe(true);
  });

  it('rejects an oversized or malformed payload', () => {
    expect(rawPageSchema.safeParse(raw({ mainText: 'x'.repeat(60_000) })).success).toBe(false);
    expect(rawPageSchema.safeParse(raw({ jsonLd: Array(21).fill('{}') })).success).toBe(false);
    expect(rawPageSchema.safeParse({ url: 'https://x.com' }).success).toBe(false);
  });
});
