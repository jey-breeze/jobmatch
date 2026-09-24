import { describe, expect, it } from 'vitest';
import { FetchError, type AdapterContext } from '@/lib/types';
import { ADAPTERS } from '../registry';
import { ashbyAdapter } from '../adapters/ashby';
import { remotiveAdapter } from '../adapters/remotive';
import { greenhouseAdapter } from '../adapters/greenhouse';
import { leverAdapter } from '../adapters/lever';
import { searchesFor, usajobsAdapter } from '../adapters/usajobs';
import { MBA_FEDERAL_TITLES } from '../title-presets';

/** Builds a fake `ctx.fetch` that ignores the URL and always returns `body`. */
function fakeFetch(body: unknown, ok = true, status = 200): AdapterContext['fetch'] {
  return (async () =>
    ({
      ok,
      status,
      json: async () => body,
    }) as Response) as AdapterContext['fetch'];
}

function baseCtx(overrides: Partial<AdapterContext> = {}): AdapterContext {
  return {
    limit: 50,
    fetch: fakeFetch({}),
    ...overrides,
  };
}

// Trimmed capture of a real https://remotive.com/api/remote-jobs response
// (2026-07-31): top-level noise fields (legal notice, job-count) included on
// purpose, since a real adapter has to ignore those and find `.jobs[]`.
const REMOTIVE_FIXTURE = {
  '00-warning': 'Remotive main domain moved...',
  'job-count': 2,
  jobs: [
    {
      id: 2091081,
      url: 'https://remotive.com/remote-jobs/design/senior-graphic-designer-2091081',
      title: 'Senior Graphic Designer',
      company_name: 'Lemon.io',
      category: 'Design',
      job_type: 'full_time',
      publication_date: '2026-07-28T14:23:05',
      candidate_required_location: 'Americas, Europe, Asia, Africa, Oceania',
      salary: '',
      description: '<p>Are you a talented designer? <strong>Remote</strong> role.</p>',
    },
    {
      // Missing company_name -> must be filtered out, not passed through with "".
      id: 999,
      url: 'https://remotive.com/remote-jobs/incomplete-999',
      title: 'Incomplete Listing',
      company_name: '',
      publication_date: '2026-07-28T14:23:05',
      candidate_required_location: 'Remote',
      salary: '$120k - $150k',
      description: 'no company here',
    },
  ],
};

describe('remotiveAdapter.fetchJobs', () => {
  it('maps a fixture response into IngestedJob[]', async () => {
    const jobs = await remotiveAdapter.fetchJobs({}, baseCtx({ fetch: fakeFetch(REMOTIVE_FIXTURE) }));

    expect(jobs).toHaveLength(1);
    const job = jobs[0];
    expect(job.title).toBe('Senior Graphic Designer');
    expect(job.company).toBe('Lemon.io');
    expect(job.source_type).toBe('remotive');
    expect(job.external_id).toBe('2091081');
    expect(job.remote_mode).toBe('remote');
    expect(job.description).toContain('Are you a talented designer? Remote role.');
    expect(job.description).not.toContain('<p>');
    expect(job.url).toBe('https://remotive.com/remote-jobs/design/senior-graphic-designer-2091081');
  });

  it('filters out entries missing a required field', async () => {
    const jobs = await remotiveAdapter.fetchJobs({}, baseCtx({ fetch: fakeFetch(REMOTIVE_FIXTURE) }));
    expect(jobs.find((j) => j.title === 'Incomplete Listing')).toBeUndefined();
  });

  it('throws a descriptive error on non-2xx response', async () => {
    await expect(
      remotiveAdapter.fetchJobs({}, baseCtx({ fetch: fakeFetch({}, false, 503) })),
    ).rejects.toThrow(/Remotive/);
  });

  it('throws on malformed payload missing .jobs[]', async () => {
    await expect(
      remotiveAdapter.fetchJobs({}, baseCtx({ fetch: fakeFetch({ oops: true }) })),
    ).rejects.toThrow(/malformed/i);
  });
});

// Trimmed capture of a real
// https://boards-api.greenhouse.io/v1/boards/stripe/jobs?content=true
// response (2026-07-31). Note `content` is HTML-escaped by Greenhouse: the
// tags themselves come through as entities.
const GREENHOUSE_FIXTURE = {
  jobs: [
    {
      id: 7954688,
      title: 'Account Executive, AI Sales (Grower)',
      absolute_url: 'https://stripe.com/jobs/search?gh_jid=7954688',
      company_name: 'Stripe',
      location: { name: 'San Francisco, CA' },
      first_published: '2026-06-02T08:58:57-04:00',
      updated_at: '2026-07-27T11:17:30-04:00',
      content: '&lt;h2&gt;Who we are&lt;/h2&gt;\n&lt;p&gt;Stripe is a financial infrastructure platform.&lt;/p&gt;',
    },
  ],
  meta: { total: 1 },
};

describe('greenhouseAdapter.fetchJobs', () => {
  it('maps a fixture response and decodes escaped HTML content', async () => {
    const jobs = await greenhouseAdapter.fetchJobs(
      { board_token: 'stripe' },
      baseCtx({ fetch: fakeFetch(GREENHOUSE_FIXTURE) }),
    );

    expect(jobs).toHaveLength(1);
    const job = jobs[0];
    expect(job.title).toBe('Account Executive, AI Sales (Grower)');
    expect(job.company).toBe('Stripe');
    expect(job.location).toBe('San Francisco, CA');
    expect(job.source_name).toBe('Greenhouse: stripe');
    expect(job.description).toBe('Who we are Stripe is a financial infrastructure platform.');
    expect(job.description).not.toContain('&lt;');
    expect(job.description).not.toContain('<h2>');
  });

  it('throws when board_token is missing', async () => {
    await expect(greenhouseAdapter.fetchJobs({}, baseCtx())).rejects.toThrow(/board_token/);
  });

  it('throws a descriptive error on non-2xx response', async () => {
    await expect(
      greenhouseAdapter.fetchJobs({ board_token: 'nope' }, baseCtx({ fetch: fakeFetch({}, false, 404) })),
    ).rejects.toThrow(/Greenhouse/);
  });
});

// Trimmed capture of a real https://api.lever.co/v0/postings/palantir?mode=json
// response (2026-07-31): a bare top-level array.
const LEVER_FIXTURE = [
  {
    id: 'ac978161-6f46-4f6b-ad9e-a258e642751c',
    text: 'Administrative Business Partner',
    hostedUrl: 'https://jobs.lever.co/palantir/ac978161-6f46-4f6b-ad9e-a258e642751c',
    createdAt: 1711403416463,
    categories: { location: 'London, United Kingdom', team: 'Administrative' },
    workplaceType: 'hybrid',
    descriptionPlain: 'A World-Changing Company. The Role: administrative support.',
  },
];

describe('leverAdapter.fetchJobs', () => {
  it('maps a bare-array fixture response', async () => {
    const jobs = await leverAdapter.fetchJobs({ company: 'palantir' }, baseCtx({ fetch: fakeFetch(LEVER_FIXTURE) }));

    expect(jobs).toHaveLength(1);
    const job = jobs[0];
    expect(job.title).toBe('Administrative Business Partner');
    // Lever's API exposes no company display name, so the slug is title-cased —
    // the raw slug would show on every card and would split the learning
    // layer's `company:` affinity between "palantir" and "Palantir".
    expect(job.company).toBe('Palantir');
    expect(job.location).toBe('London, United Kingdom');
    expect(job.remote_mode).toBe('hybrid');
    expect(job.posted_at).toBe(new Date(1711403416463).toISOString());
  });

  it('title-cases multi-word slugs', async () => {
    const jobs = await leverAdapter.fetchJobs(
      { company: 'acme-corp' },
      baseCtx({ fetch: fakeFetch(LEVER_FIXTURE) }),
    );
    expect(jobs[0].company).toBe('Acme Corp');
  });

  it('prefers an explicit display name over the slug', async () => {
    const jobs = await leverAdapter.fetchJobs(
      { company: 'palantir', company_name: 'Palantir Technologies' },
      baseCtx({ fetch: fakeFetch(LEVER_FIXTURE) }),
    );
    expect(jobs[0].company).toBe('Palantir Technologies');
    expect(jobs[0].source_name).toBe('Lever: Palantir Technologies');
  });

  it('throws when company is missing', async () => {
    await expect(leverAdapter.fetchJobs({}, baseCtx())).rejects.toThrow(/company/);
  });
});

// A fake USAJOBS API. Each search value (the PositionTitle or Keyword sent)
// has its own pool of postings — `pools[value]` of them, default 0 — served
// by Page + ResultsPerPage, so pagination and per-title budgets can be tested.
// Every request's params are recorded in `log`.
function usaFetch(
  pools: Record<string, number>,
  log: Array<{ field: string; value: string; page: number; per: number }> = [],
  sharedUrls = false,
): AdapterContext['fetch'] {
  return (async (url: string) => {
    const u = new URL(url);
    const field = u.searchParams.has('PositionTitle') ? 'PositionTitle' : 'Keyword';
    const value = u.searchParams.get(field) ?? '';
    const page = Number(u.searchParams.get('Page') ?? '1');
    const per = Number(u.searchParams.get('ResultsPerPage') ?? '25');
    log.push({ field, value, page, per });
    const total = pools[value] ?? 0;
    const start = (page - 1) * per;
    const items: Array<Record<string, unknown>> = [];
    for (let i = start; i < Math.min(start + per, total); i++) {
      // sharedUrls: every search returns the same postings, to test dedup.
      const id = sharedUrls ? `${i}` : `${value}-${i}`;
      items.push({
        MatchedObjectDescriptor: {
          PositionID: `PID-${id}`,
          PositionTitle: `${value} ${i}`,
          OrganizationName: `Agency ${i}`,
          PositionLocationDisplay: 'Washington, District of Columbia',
          PositionURI: `https://www.usajobs.gov/job/${encodeURIComponent(id)}`,
          PublicationStartDate: '2026-09-20T00:00:00Z',
          UserArea: { Details: { JobSummary: 'Federal role.' } },
          PositionRemuneration: [
            { MinimumRange: '100000', MaximumRange: '150000', RateIntervalCode: 'Per Year' },
          ],
        },
      });
    }
    return { ok: true, status: 200, json: async () => ({ SearchResult: { SearchResultItems: items } }) } as Response;
  }) as AdapterContext['fetch'];
}

const USA_CONFIG = { api_key: 'k', email: 'test@example.gov' };

describe('usajobs searchesFor', () => {
  it('uses titles first, one PositionTitle search each, split and de-duplicated', () => {
    expect(searchesFor({ titles: 'Program Analyst; Budget Analyst,\nprogram analyst', query: 'ignored' })).toEqual([
      { field: 'PositionTitle', value: 'Program Analyst' },
      { field: 'PositionTitle', value: 'Budget Analyst' },
    ]);
  });

  it('falls back to a single Keyword search when only a keyword is set', () => {
    expect(searchesFor({ query: 'program manager' })).toEqual([{ field: 'Keyword', value: 'program manager' }]);
  });

  it('uses the MBA preset when neither titles nor a keyword is set', () => {
    const searches = searchesFor({});
    expect(searches).toHaveLength(MBA_FEDERAL_TITLES.length);
    expect(searches.every((s) => s.field === 'PositionTitle')).toBe(true);
  });
});

describe('usajobsAdapter.fetchJobs', () => {
  it('maps fields and filters rows missing title/company/url', async () => {
    const body = {
      SearchResult: {
        SearchResultItems: [
          {
            MatchedObjectDescriptor: {
              PositionID: 'PID-1',
              PositionTitle: 'Data Scientist',
              OrganizationName: 'Department of Energy',
              PositionLocationDisplay: 'Washington, District of Columbia',
              PositionURI: 'https://www.usajobs.gov/job/1',
              PublicationStartDate: '2026-09-20T00:00:00Z',
              UserArea: { Details: { JobSummary: 'Do science.' } },
              PositionRemuneration: [{ MinimumRange: '120000', MaximumRange: '160000', RateIntervalCode: 'Per Year' }],
            },
          },
          // Missing OrganizationName -> filtered out, not passed through as "".
          {
            MatchedObjectDescriptor: {
              PositionTitle: 'Ghost Role',
              PositionURI: 'https://www.usajobs.gov/job/2',
            },
          },
        ],
      },
    };
    const jobs = await usajobsAdapter.fetchJobs(
      { ...USA_CONFIG, query: 'data scientist' },
      baseCtx({ fetch: fakeFetch(body) }),
    );
    expect(jobs).toHaveLength(1);
    expect(jobs[0].title).toBe('Data Scientist');
    expect(jobs[0].company).toBe('Department of Energy');
    expect(jobs[0].url).toBe('https://www.usajobs.gov/job/1');
    expect(typeof jobs[0].salary_min).toBe('number');
  });

  it('throws when no API key is available', async () => {
    const savedKey = process.env.USAJOBS_API_KEY;
    const savedEmail = process.env.USAJOBS_EMAIL;
    delete process.env.USAJOBS_API_KEY;
    delete process.env.USAJOBS_EMAIL;
    try {
      await expect(usajobsAdapter.fetchJobs({}, baseCtx({ fetch: usaFetch({}) }))).rejects.toThrow(/API key/);
    } finally {
      if (savedKey !== undefined) process.env.USAJOBS_API_KEY = savedKey;
      if (savedEmail !== undefined) process.env.USAJOBS_EMAIL = savedEmail;
    }
  });

  it('keeps a keyword-only source exactly as before: one Keyword search, ctx.limit jobs', async () => {
    const log: Array<{ field: string; value: string; page: number; per: number }> = [];
    const jobs = await usajobsAdapter.fetchJobs(
      { ...USA_CONFIG, query: 'program manager' },
      baseCtx({ limit: 50, fetch: usaFetch({ 'program manager': 500 }, log) }),
    );
    expect(jobs).toHaveLength(50);
    expect(log).toEqual([{ field: 'Keyword', value: 'program manager', page: 1, per: 50 }]);
  });

  it('paginates a search across pages up to max_results', async () => {
    const log: Array<{ field: string; value: string; page: number; per: number }> = [];
    const jobs = await usajobsAdapter.fetchJobs(
      { ...USA_CONFIG, query: 'program manager', max_results: '120', page_size: '50' },
      baseCtx({ fetch: usaFetch({ 'program manager': 500 }, log) }),
    );
    expect(jobs).toHaveLength(120);
    expect(log.map((r) => r.page)).toEqual([1, 2, 3]); // 50 + 50 + 20
    expect(new Set(jobs.map((j) => j.url)).size).toBe(120);
  });

  it('stops on a short page before reaching max_results', async () => {
    const log: Array<{ field: string; value: string; page: number; per: number }> = [];
    const jobs = await usajobsAdapter.fetchJobs(
      { ...USA_CONFIG, query: 'program manager', max_results: '300', page_size: '50' },
      baseCtx({ fetch: usaFetch({ 'program manager': 70 }, log) }),
    );
    expect(jobs).toHaveLength(70);
    expect(log).toHaveLength(2); // page 2 is short (20 < 50), so it stops
  });

  it('clamps page size to 500 and max results to the hard ceiling', async () => {
    const jobs = await usajobsAdapter.fetchJobs(
      { ...USA_CONFIG, query: 'program manager', page_size: '9999', max_results: '99999' },
      baseCtx({ fetch: usaFetch({ 'program manager': 1000 }) }),
    );
    expect(jobs).toHaveLength(500); // hard ceiling caps the run
  });

  it('searches each title against PositionTitle and splits the budget between them', async () => {
    const log: Array<{ field: string; value: string; page: number; per: number }> = [];
    const jobs = await usajobsAdapter.fetchJobs(
      { ...USA_CONFIG, titles: 'Program Analyst, Budget Analyst', query: 'ignored', max_results: '10' },
      baseCtx({ fetch: usaFetch({ 'Program Analyst': 100, 'Budget Analyst': 100 }, log) }),
    );
    expect(jobs).toHaveLength(10);
    expect(log.every((r) => r.field === 'PositionTitle')).toBe(true);
    expect(jobs.filter((j) => j.title.startsWith('Program Analyst'))).toHaveLength(5);
    expect(jobs.filter((j) => j.title.startsWith('Budget Analyst'))).toHaveLength(5);
  });

  it('passes a thin title’s unused share to the titles after it', async () => {
    const jobs = await usajobsAdapter.fetchJobs(
      { ...USA_CONFIG, titles: 'Economist, Program Analyst', max_results: '10' },
      baseCtx({ fetch: usaFetch({ Economist: 2, 'Program Analyst': 100 }) }),
    );
    expect(jobs).toHaveLength(10);
    expect(jobs.filter((j) => j.title.startsWith('Economist'))).toHaveLength(2);
    expect(jobs.filter((j) => j.title.startsWith('Program Analyst'))).toHaveLength(8);
  });

  it('keeps a posting once when it matches more than one title', async () => {
    const jobs = await usajobsAdapter.fetchJobs(
      { ...USA_CONFIG, titles: 'Program Manager, Project Manager', max_results: '20' },
      baseCtx({ fetch: usaFetch({ 'Program Manager': 3, 'Project Manager': 3 }, [], true) }),
    );
    expect(jobs).toHaveLength(3); // both titles return the same three postings
  });

  it('uses the MBA preset when no titles or keyword are configured', async () => {
    const log: Array<{ field: string; value: string; page: number; per: number }> = [];
    const pools = Object.fromEntries(MBA_FEDERAL_TITLES.map((t) => [t, 10]));
    const jobs = await usajobsAdapter.fetchJobs(
      { ...USA_CONFIG, max_results: String(MBA_FEDERAL_TITLES.length * 2) },
      baseCtx({ fetch: usaFetch(pools, log) }),
    );
    expect(jobs).toHaveLength(MBA_FEDERAL_TITLES.length * 2);
    expect(new Set(log.map((r) => r.value))).toEqual(new Set(MBA_FEDERAL_TITLES));
  });
});

describe('staleness: adapters report every posting a source still lists', () => {
  // A `since` after every posting: the old behaviour returned nothing, so the
  // board's existing jobs were never re-reported and reconcile closed them.
  const LATER = '2099-01-01T00:00:00.000Z';

  const greenhouseBoard = (n: number) => ({
    jobs: Array.from({ length: n }, (_, i) => ({
      id: i,
      title: `Role ${i}`,
      absolute_url: `https://job-boards.greenhouse.io/acme/jobs/${i}`,
      location: { name: 'Remote' },
      company_name: 'Acme',
      content: 'A role.',
      first_published: '2026-08-01T00:00:00Z',
    })),
  });

  it('greenhouse ignores since and returns the whole board past the limit', async () => {
    const jobs = await greenhouseAdapter.fetchJobs(
      { board_token: 'acme' },
      baseCtx({ limit: 2, since: LATER, fetch: fakeFetch(greenhouseBoard(5)) }),
    );
    expect(jobs).toHaveLength(5);
  });

  it('lever ignores since and returns the whole board past the limit', async () => {
    const postings = Array.from({ length: 4 }, (_, i) => ({
      id: `p${i}`,
      text: `Role ${i}`,
      hostedUrl: `https://jobs.lever.co/acme/p${i}`,
      createdAt: Date.parse('2026-08-01T00:00:00Z'),
      categories: { location: 'Remote' },
      descriptionPlain: 'A role.',
    }));
    const jobs = await leverAdapter.fetchJobs({ company: 'acme' }, baseCtx({ limit: 1, since: LATER, fetch: fakeFetch(postings) }));
    expect(jobs).toHaveLength(4);
  });

  it('remotive ignores since but still stops at the limit it requested', async () => {
    const jobs = await remotiveAdapter.fetchJobs({}, baseCtx({ since: LATER, fetch: fakeFetch(REMOTIVE_FIXTURE) }));
    expect(jobs).toHaveLength(1);
  });
});

describe('closing by board: which sources can, and how failures are typed', () => {
  it('only Greenhouse, Ashby and Lever return whole boards', () => {
    const whole = Object.values(ADAPTERS).filter((a) => a.listsWholeBoard).map((a) => a.type).sort();
    expect(whole).toEqual(['ashby', 'greenhouse', 'lever']);
  });

  it.each([
    ['greenhouse', () => greenhouseAdapter.fetchJobs({ board_token: 'gone' }, baseCtx({ fetch: fakeFetch({}, false, 404) }))],
    ['ashby', () => ashbyAdapter.fetchJobs({ board_name: 'gone' }, baseCtx({ fetch: fakeFetch({}, false, 404) }))],
    ['lever', () => leverAdapter.fetchJobs({ company: 'gone' }, baseCtx({ fetch: fakeFetch({}, false, 404) }))],
  ])('%s throws a FetchError carrying the HTTP status', async (_name, run) => {
    const error = await run().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(FetchError);
    expect((error as FetchError).status).toBe(404);
  });
});
