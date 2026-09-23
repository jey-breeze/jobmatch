import { describe, expect, it } from 'vitest';
import type { AdapterContext } from '@/lib/types';
import { remotiveAdapter } from '../adapters/remotive';
import { greenhouseAdapter } from '../adapters/greenhouse';
import { leverAdapter } from '../adapters/lever';
import { usajobsAdapter } from '../adapters/usajobs';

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

// A fake USAJOBS API that honors Page + ResultsPerPage against `total`
// synthetic postings, so pagination can be tested. `counter.pages` records
// how many requests were made.
function usaFetch(total: number, counter?: { pages: number }): AdapterContext['fetch'] {
  return (async (url: string) => {
    const u = new URL(url);
    const page = Number(u.searchParams.get('Page') ?? '1');
    const per = Number(u.searchParams.get('ResultsPerPage') ?? '25');
    if (counter) counter.pages += 1;
    const start = (page - 1) * per;
    const items: Array<Record<string, unknown>> = [];
    for (let i = start; i < Math.min(start + per, total); i++) {
      items.push({
        MatchedObjectDescriptor: {
          PositionID: `PID-${i}`,
          PositionTitle: `Program Manager ${i}`,
          OrganizationName: `Agency ${i}`,
          PositionLocationDisplay: 'Washington, District of Columbia',
          PositionURI: `https://www.usajobs.gov/job/${i}`,
          PublicationStartDate: '2026-09-20T00:00:00Z',
          UserArea: { Details: { JobSummary: 'Federal program management role.' } },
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
    const jobs = await usajobsAdapter.fetchJobs(USA_CONFIG, baseCtx({ fetch: fakeFetch(body) }));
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
      await expect(usajobsAdapter.fetchJobs({}, baseCtx({ fetch: usaFetch(10) }))).rejects.toThrow(/API key/);
    } finally {
      if (savedKey !== undefined) process.env.USAJOBS_API_KEY = savedKey;
      if (savedEmail !== undefined) process.env.USAJOBS_EMAIL = savedEmail;
    }
  });

  it('defaults max jobs to ctx.limit when unset (unchanged behavior)', async () => {
    const counter = { pages: 0 };
    const jobs = await usajobsAdapter.fetchJobs(USA_CONFIG, baseCtx({ limit: 50, fetch: usaFetch(500, counter) }));
    expect(jobs).toHaveLength(50);
    expect(counter.pages).toBe(1); // one page of 50 reaches the default target
  });

  it('paginates across pages up to max_results', async () => {
    const counter = { pages: 0 };
    const jobs = await usajobsAdapter.fetchJobs(
      { ...USA_CONFIG, max_results: '120', page_size: '50' },
      baseCtx({ fetch: usaFetch(500, counter) }),
    );
    expect(jobs).toHaveLength(120);
    expect(counter.pages).toBe(3); // 50 + 50 + 20
    // Distinct postings across pages, not the first page repeated.
    expect(new Set(jobs.map((j) => j.url)).size).toBe(120);
  });

  it('stops on a short page before reaching max_results', async () => {
    const counter = { pages: 0 };
    const jobs = await usajobsAdapter.fetchJobs(
      { ...USA_CONFIG, max_results: '300', page_size: '50' },
      baseCtx({ fetch: usaFetch(70, counter) }),
    );
    expect(jobs).toHaveLength(70);
    expect(counter.pages).toBe(2); // page 2 is short (20 < 50), so it stops
  });

  it('clamps page size to 500 and max results to the hard ceiling', async () => {
    const jobs = await usajobsAdapter.fetchJobs(
      { ...USA_CONFIG, page_size: '9999', max_results: '99999' },
      baseCtx({ fetch: usaFetch(1000) }),
    );
    expect(jobs).toHaveLength(500); // hard ceiling caps the run
  });
});
