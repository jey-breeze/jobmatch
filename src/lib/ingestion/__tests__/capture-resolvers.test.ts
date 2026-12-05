import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RawPage } from '@/lib/ext/page-job';

vi.mock('@/lib/llm', () => ({ structured: vi.fn(async () => null) }));

const { claimedUrl, resolveKnownAts, RESOLVERS } = await import('../capture-resolvers');
const { ashbyResolver } = await import('../capture-resolvers/ashby');
const { greenhouseResolver } = await import('../capture-resolvers/greenhouse');
const { workdayEmployer, workdayResolver } = await import('../capture-resolvers/workday');
const { captureJob } = await import('../capture');

// Shapes recorded from the live APIs on 2026-09-23, trimmed.
const WORKDAY_JOB = {
  jobPostingInfo: {
    title: 'Software QA Engineer',
    jobDescription: '<p>NVIDIA has been transforming computer graphics.</p><ul><li>Test drivers</li></ul>',
    location: 'US, CA, Santa Clara',
    startDate: '2026-09-23',
    timeType: 'Full time',
    externalUrl:
      'https://nvidia.wd5.myworkdayjobs.com/NVIDIAExternalCareerSite/job/US-CA-Santa-Clara/Software-QA-Engineer_JR2026242',
    jobReqId: 'JR2026242',
  },
  hiringOrganization: { name: '2100 NVIDIA USA', url: '' },
  similarJobs: [],
};

const GREENHOUSE_JOB = {
  id: 8002339003,
  title: 'Furniture Project/Installation Manager - #925',
  company_name: 'Allen Integrated Solutions',
  location: { name: 'Washington, District of Columbia, United States' },
  absolute_url: 'https://job-boards.greenhouse.io/allenintegratedsolutions/jobs/8002339003',
  first_published: '2026-09-22T10:14:59-04:00',
  updated_at: '2026-09-22T10:14:59-04:00',
  content: '&lt;p&gt;&lt;strong&gt;Installation Manager&lt;/strong&gt;&lt;/p&gt;&lt;p&gt;Lead installs.&lt;/p&gt;',
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('workdayResolver.requestFor', () => {
  const request = (u: string) => workdayResolver.requestFor(new URL(u));
  const API = 'https://nvidia.wd5.myworkdayjobs.com/wday/cxs/nvidia/NVIDIAExternalCareerSite/job/';

  it('resolves the job page, the split view, localized paths and the apply page', () => {
    expect(
      request('https://nvidia.wd5.myworkdayjobs.com/NVIDIAExternalCareerSite/job/US-CA-Santa-Clara/Software-QA-Engineer_JR2026242'),
    ).toBe(`${API}Software-QA-Engineer_JR2026242`);
    expect(
      request('https://nvidia.wd5.myworkdayjobs.com/en-US/NVIDIAExternalCareerSite/details/Software-QA-Engineer_JR2026242'),
    ).toBe(`${API}Software-QA-Engineer_JR2026242`);
    expect(
      request(
        'https://nvidia.wd5.myworkdayjobs.com/NVIDIAExternalCareerSite/job/US-CA-Santa-Clara/Compensation-Analyst_JR2021092-1/apply',
      ),
    ).toBe(`${API}Compensation-Analyst_JR2021092-1`);
  });

  it('ignores search pages, other hosts and plain http', () => {
    expect(request('https://nvidia.wd5.myworkdayjobs.com/NVIDIAExternalCareerSite')).toBeNull();
    expect(request('https://evil.example.com/Site/job/x/Job_1')).toBeNull();
    expect(request('https://nvidia.wd5.myworkdayjobs.com.evil.com/Site/job/x/Job_1')).toBeNull();
    expect(request('http://nvidia.wd5.myworkdayjobs.com/Site/job/x/Job_1')).toBeNull();
  });

  it('never builds a request from unsafe path segments', () => {
    expect(request('https://nvidia.wd5.myworkdayjobs.com/Site/details/..')).toBeNull();
    expect(request('https://nvidia.wd5.myworkdayjobs.com/Site/job/x/Job_1%2F..%2Fadmin')).toBeNull();
    expect(request('https://nvidia.wd5.myworkdayjobs.com/Site/details/%2e%2e')).toBeNull();
  });
});

describe('workdayEmployer', () => {
  it('recovers the brand from legal-entity names', () => {
    expect(workdayEmployer('2100 NVIDIA USA', 'nvidia')).toBe('NVIDIA');
    expect(workdayEmployer('100 Salesforce, Inc.', 'salesforce')).toBe('Salesforce');
    expect(workdayEmployer('1114 Target Enterprise Inc', 'target')).toBe('Target');
    expect(workdayEmployer('ADUS-Adobe Inc.', 'adobe')).toBe('Adobe');
    expect(workdayEmployer('Wells Fargo Bank, N.A.', 'wellsfargo')).toBe('Wells Fargo');
  });

  it('falls back to the cleaned entity name, then the tenant', () => {
    expect(workdayEmployer('310 Acme Holdings, Inc.', 'acmecareers')).toBe('Acme Holdings');
    expect(workdayEmployer(null, 'target')).toBe('Target');
  });
});

describe('workdayResolver.parse', () => {
  const splitView = new URL(
    'https://nvidia.wd5.myworkdayjobs.com/en-US/NVIDIAExternalCareerSite/details/Software-QA-Engineer_JR2026242',
  );

  it('maps the posting and moves a split-view capture to its job URL', () => {
    expect(workdayResolver.parse(WORKDAY_JOB, splitView)).toMatchObject({
      url: WORKDAY_JOB.jobPostingInfo.externalUrl,
      title: 'Software QA Engineer',
      company: 'NVIDIA',
      location: 'US, CA, Santa Clara',
      datePosted: '2026-09-23',
      employmentType: 'full time',
      source: 'structured',
    });
  });

  it('lists extra locations and marks remote roles', () => {
    const body = {
      ...WORKDAY_JOB,
      jobPostingInfo: {
        ...WORKDAY_JOB.jobPostingInfo,
        location: 'San Francisco',
        additionalLocations: ['San Jose', 'Seattle'],
        remoteType: 'Fully Remote',
      },
    };
    expect(workdayResolver.parse(body, splitView)?.location).toBe('Remote · San Francisco + 2 more');
  });

  it('keeps the page URL when externalUrl points elsewhere, and rejects bad bodies', () => {
    const body = { ...WORKDAY_JOB, jobPostingInfo: { ...WORKDAY_JOB.jobPostingInfo, externalUrl: 'https://evil.com/x' } };
    expect(workdayResolver.parse(body, splitView)?.url).toBe(splitView.toString());
    expect(workdayResolver.parse({ error: 'not found' }, splitView)).toBeNull();
  });
});

describe('greenhouseResolver', () => {
  it('builds the board API request for board and embed URLs', () => {
    const request = (u: string) => greenhouseResolver.requestFor(new URL(u));
    const API = 'https://boards-api.greenhouse.io/v1/boards/acme/jobs/123';
    expect(request('https://job-boards.greenhouse.io/acme/jobs/123')).toBe(API);
    expect(request('https://boards.greenhouse.io/acme/jobs/123?gh_src=x')).toBe(API);
    expect(request('https://boards.greenhouse.io/embed/job_app?for=acme&token=123')).toBe(API);
    expect(request('https://job-boards.greenhouse.io/acme')).toBeNull();
    expect(request('https://job-boards.greenhouse.io/acme/jobs/abc')).toBeNull();
    expect(request('https://acme.com/careers?gh_jid=123')).toBeNull();
  });

  it('maps fields the way the Greenhouse feed adapter does', () => {
    const page = greenhouseResolver.parse(GREENHOUSE_JOB, new URL(GREENHOUSE_JOB.absolute_url));
    expect(page).toMatchObject({
      url: GREENHOUSE_JOB.absolute_url,
      title: 'Furniture Project/Installation Manager - #925',
      company: 'Allen Integrated Solutions',
      location: 'Washington, District of Columbia, United States',
      datePosted: '2026-09-22T10:14:59-04:00',
    });
    expect(page?.description).toBe('Installation Manager\nLead installs.');
  });
});

// Shape recorded from the live API on 2026-09-25, trimmed.
const ASHBY_BOARD = {
  apiVersion: '1',
  jobs: [
    {
      id: 'a4819b95-cc2f-42ee-b686-d915ab6e9610',
      title: 'Customer Success Manager',
      location: 'Remote',
      jobUrl: 'https://jobs.ashbyhq.com/roadrunner/a4819b95-cc2f-42ee-b686-d915ab6e9610',
      publishedAt: '2026-04-01T10:00:00.000+00:00',
      descriptionPlain: 'Own renewals.',
    },
    {
      id: 'c6deb47b-9074-47e7-855f-8490f48d7f05',
      title: 'Solutions Architect',
      location: 'Remote',
      jobUrl: 'https://jobs.ashbyhq.com/roadrunner/c6deb47b-9074-47e7-855f-8490f48d7f05',
      publishedAt: '2026-04-13T13:29:06.611+00:00',
      descriptionPlain: 'Design deployments with customers.',
      descriptionHtml: '<p>Design deployments with customers.</p>',
    },
  ],
};

describe('ashbyResolver', () => {
  const SA = 'https://jobs.ashbyhq.com/roadrunner/c6deb47b-9074-47e7-855f-8490f48d7f05';

  it('builds the board API request for a posting and its application page', () => {
    const board = 'https://api.ashbyhq.com/posting-api/job-board/roadrunner';
    expect(ashbyResolver.requestFor(new URL(SA))).toBe(board);
    expect(ashbyResolver.requestFor(new URL(`${SA}/application`))).toBe(board);
  });

  it('ignores the board page, other hosts, plain http and unsafe segments', () => {
    expect(ashbyResolver.requestFor(new URL('https://jobs.ashbyhq.com/roadrunner'))).toBeNull();
    expect(ashbyResolver.requestFor(new URL('https://example.com/roadrunner/c6deb47b-9074-47e7-855f-8490f48d7f05'))).toBeNull();
    expect(ashbyResolver.requestFor(new URL('http://jobs.ashbyhq.com/roadrunner/c6deb47b-9074-47e7-855f-8490f48d7f05'))).toBeNull();
    expect(ashbyResolver.requestFor(new URL('https://jobs.ashbyhq.com/road%2Frunner/c6deb47b-9074-47e7-855f-8490f48d7f05'))).toBeNull();
    expect(ashbyResolver.requestFor(new URL(`${SA}/something/else`))).toBeNull();
  });

  it('picks the posting the URL names, not another on the board', () => {
    const page = ashbyResolver.parse(ASHBY_BOARD, new URL(`${SA}/application`));
    expect(page).toMatchObject({
      url: SA,
      title: 'Solutions Architect',
      company: 'roadrunner',
      location: 'Remote',
      description: 'Design deployments with customers.',
      datePosted: '2026-04-13T13:29:06.611+00:00',
      source: 'structured',
      looksLikeJob: true,
    });
  });

  it('is null for a posting the board does not list, or a bad body', () => {
    const unlisted = new URL('https://jobs.ashbyhq.com/roadrunner/00000000-0000-4000-8000-000000000000');
    expect(ashbyResolver.parse(ASHBY_BOARD, unlisted)).toBeNull();
    expect(ashbyResolver.parse({ nope: true }, new URL(SA))).toBeNull();
  });
});

describe('resolveKnownAts', () => {
  it('has a resolver for each ATS it claims', () => {
    expect(RESOLVERS.map((r) => r.name)).toEqual(['workday', 'greenhouse', 'ashby', 'adp']);
  });

  it('makes one bounded, no-redirect request and returns the posting', async () => {
    const fetchMock = vi.fn(async () => jsonResponse(GREENHOUSE_JOB));
    const result = await resolveKnownAts(GREENHOUSE_JOB.absolute_url, fetchMock);
    expect(result?.resolver).toBe('greenhouse');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(init.redirect).toBe('error');
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it('does nothing for URLs no resolver claims', async () => {
    const fetchMock = vi.fn();
    expect(await resolveKnownAts('https://jobs.lever.co/acme/1', fetchMock)).toBeNull();
    expect(await resolveKnownAts('not a url', fetchMock)).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('returns null, logged, on a 404, a network error or a bad body', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const url = GREENHOUSE_JOB.absolute_url;
    expect(await resolveKnownAts(url, async () => jsonResponse({}, 404))).toBeNull();
    expect(
      await resolveKnownAts(url, async () => {
        throw new TypeError('fetch failed');
      }),
    ).toBeNull();
    expect(await resolveKnownAts(url, async () => jsonResponse({ nope: true }))).toBeNull();
    expect(log).toHaveBeenCalledTimes(3);
  });
});

describe('captureJob with a known ATS', () => {
  const splitViewPage: RawPage = {
    url: 'https://nvidia.wd5.myworkdayjobs.com/en-US/NVIDIAExternalCareerSite/details/Software-QA-Engineer_JR2026242',
    docTitle: 'Search for Jobs',
    ogTitle: 'CAREERS AT NVIDIA',
    ogSiteName: null,
    h1: 'CAREERS AT NVIDIA',
    jsonLd: [],
    mainText: '2000 JOBS FOUND\nSoftware QA Engineer\nSenior Applied AI Engineer\n...',
  };

  it('reads a Workday split view from the API, not the page, with no LLM claim', async () => {
    const claim = vi.fn(async () => true);
    const result = await captureJob(splitViewPage, claim, async () => jsonResponse(WORKDAY_JOB));
    expect(claim).not.toHaveBeenCalled();
    expect(result).toMatchObject({
      ok: true,
      extraction: 'ats',
      job: {
        title: 'Software QA Engineer',
        company: 'NVIDIA',
        url: WORKDAY_JOB.jobPostingInfo.externalUrl,
        source_name: 'nvidia.wd5.myworkdayjobs.com',
      },
    });
  });

  it('falls back to reading the page when the API fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const claim = vi.fn(async () => false);
    const result = await captureJob(splitViewPage, claim, async () => jsonResponse({}, 503));
    expect(claim).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({ ok: true, extraction: 'page' });
  });
});

// A Greenhouse board embedded on the employer's own careers site, as
// artisight.com/positions/ showed it on 2026-12-03: the page names nothing,
// the frame names the board and the posting.
const EMBED_PAGE = 'https://artisight.com/positions/?gh_jid=4519712009';
// Saved links are cleaned the same way for every capture (canonicalJobUrl).
const EMBED_SAVED = 'https://artisight.com/positions?gh_jid=4519712009';
const EMBED_FRAME =
  'https://job-boards.greenhouse.io/embed/job_app?for=artisight&validityToken=abc123&token=4519712009';

describe('claimedUrl', () => {
  it("prefers the page's own address when a resolver claims it", () => {
    const page = 'https://job-boards.greenhouse.io/acme/jobs/123';
    expect(claimedUrl(page, [EMBED_FRAME])).toBe(page);
  });
  it('otherwise takes the first frame a resolver claims', () => {
    expect(claimedUrl(EMBED_PAGE, ['https://www.youtube.com/embed/x', EMBED_FRAME])).toBe(EMBED_FRAME);
  });
  it('is null when nothing is claimed, including a board list with no posting open', () => {
    expect(claimedUrl(EMBED_PAGE)).toBeNull();
    expect(claimedUrl(EMBED_PAGE, ['https://job-boards.greenhouse.io/embed/job_board?for=artisight', 'not a url'])).toBeNull();
  });
});

describe('captureJob with an embedded Greenhouse board', () => {
  const embedPage: RawPage = {
    url: EMBED_PAGE,
    docTitle: 'Open Positions at Artisight | Healthcare AI Careers',
    ogTitle: null,
    ogSiteName: 'Artisight',
    h1: 'Open Positions',
    jsonLd: [],
    mainText: 'CAREERS\nOpen Positions\nHealthcare through the lens of possibility.',
    frames: [EMBED_FRAME],
  };
  const job = {
    ...GREENHOUSE_JOB,
    id: 4519712009,
    title: 'Client Success Manager',
    company_name: 'Artisight',
    location: { name: 'United States' },
    absolute_url: EMBED_PAGE,
  };

  it("reads the posting from the board the frame names, with the posting's own link", async () => {
    const claim = vi.fn(async () => true);
    const fetchImpl = vi.fn(async () => jsonResponse(job));
    const result = await captureJob(embedPage, claim, fetchImpl);
    expect(fetchImpl).toHaveBeenCalledWith(
      'https://boards-api.greenhouse.io/v1/boards/artisight/jobs/4519712009',
      expect.anything(),
    );
    expect(claim).not.toHaveBeenCalled();
    expect(result).toMatchObject({
      ok: true,
      extraction: 'ats',
      looksLikeJob: true,
      job: { title: 'Client Success Manager', company: 'Artisight', location: 'United States', url: EMBED_SAVED },
    });
  });

  it("links to the page, not the frame, when the board doesn't name the posting's address", async () => {
    const result = await captureJob(embedPage, async () => false, async () =>
      jsonResponse({ ...job, absolute_url: null }),
    );
    expect(result).toMatchObject({ ok: true, extraction: 'ats', job: { url: EMBED_SAVED } });
  });

  it('reads the page as before when no frame is claimed', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(job));
    const result = await captureJob({ ...embedPage, frames: [] }, async () => false, fetchImpl);
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(result).toMatchObject({ ok: true, extraction: 'page' });
  });
});
