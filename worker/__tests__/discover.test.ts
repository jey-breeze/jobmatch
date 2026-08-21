import { describe, expect, it, vi } from 'vitest';
import { extractSlug, ATS_HOSTS, discoverSlugs, discoverHostSlugs } from '../registry/discover';
import type { PoliteFetcher } from '../fetch';
import { backoffDelayMs, throttleWaitMs } from '../fetch';

const greenhouseReserved = ATS_HOSTS.find((h) => h.host === 'boards.greenhouse.io')!.reserved;
// Lever is no longer in ATS_HOSTS (Common Crawl can't discover it — see the
// comment above ATS_HOSTS in ../registry/discover), but extractSlug is a
// pure function still exercised with lever URLs below. Lever's reserved set
// was always empty.
const leverReserved = new Set<string>();

describe('extractSlug', () => {
  it('takes the first path segment as the slug', () => {
    expect(extractSlug('https://boards.greenhouse.io/stripe', greenhouseReserved)).toBe('stripe');
    expect(extractSlug('https://boards.greenhouse.io/stripe/jobs/12345', greenhouseReserved)).toBe(
      'stripe',
    );
    expect(extractSlug('https://jobs.lever.co/palantir/some-role', leverReserved)).toBe('palantir');
  });

  it('handles the greenhouse embed/job_board?for= form', () => {
    expect(
      extractSlug('https://boards.greenhouse.io/embed/job_board?for=airbnb', greenhouseReserved),
    ).toBe('airbnb');
  });

  it('skips a reserved leading segment with no `for` param', () => {
    expect(extractSlug('https://boards.greenhouse.io/embed/job_board', greenhouseReserved)).toBeNull();
  });

  it('rejects noise that is not a clean slug', () => {
    expect(extractSlug('https://boards.greenhouse.io/', greenhouseReserved)).toBeNull();
    expect(extractSlug('not a url', greenhouseReserved)).toBeNull();
    expect(extractSlug('https://boards.greenhouse.io/UPPER_Case', greenhouseReserved)).toBe(
      'upper_case',
    );
  });

  it('rejects standard web-root files, not just per-host reserved words', () => {
    // The real failure this covers: Common Crawl indexed jobs.lever.co/robots.txt,
    // which got treated as a company named "robots.txt" and 503'd against
    // Lever's live API. None of these are in any host's `reserved` set — the
    // rejection has to be extension-based to catch all of them uniformly.
    expect(extractSlug('https://jobs.lever.co/robots.txt', leverReserved)).toBeNull();
    expect(extractSlug('https://boards.greenhouse.io/favicon.ico', greenhouseReserved)).toBeNull();
    expect(extractSlug('https://jobs.lever.co/sitemap.xml', leverReserved)).toBeNull();
    // A real slug that merely contains a dot must still pass.
    expect(extractSlug('https://boards.greenhouse.io/acme.io', greenhouseReserved)).toBe('acme.io');
  });
});

describe('backoffDelayMs', () => {
  it('grows exponentially and caps', () => {
    expect(backoffDelayMs(0)).toBe(1000);
    expect(backoffDelayMs(1)).toBe(2000);
    expect(backoffDelayMs(2)).toBe(4000);
    expect(backoffDelayMs(20)).toBe(30000); // capped
  });
});

describe('throttleWaitMs', () => {
  it('is zero for a first request to a host', () => {
    expect(throttleWaitMs(undefined, 1000, 6000)).toBe(0);
  });
  it('waits the remainder of the interval', () => {
    expect(throttleWaitMs(1000, 3000, 6000)).toBe(4000); // 2000ms elapsed of 6000
  });
  it('is zero once the interval has passed', () => {
    expect(throttleWaitMs(1000, 8000, 6000)).toBe(0);
  });
});

describe('discoverHostSlugs', () => {
  it('includes collapse=urlkey, pageSize=1 and page= in the CDX page query, after first checking page count', async () => {
    const fetcher = {
      fetch: vi.fn(async (input: string | URL | Request) => {
        const url = String(input);
        if (url.includes('showNumPages=true')) {
          return new Response(JSON.stringify({ pages: 1, pageSize: 1, blocks: 1 }), { status: 200 });
        }
        return new Response('', { status: 200 });
      }),
    } as unknown as PoliteFetcher;

    const spec = ATS_HOSTS.find((h) => h.host === 'boards.greenhouse.io')!;
    await discoverHostSlugs(fetcher, spec, 'CC-MAIN-TEST');

    expect(fetcher.fetch).toHaveBeenCalledTimes(2); // numpages + one page
    const calls = (fetcher.fetch as ReturnType<typeof vi.fn>).mock.calls.map((c) => String(c[0]));
    expect(calls[0]).toContain('showNumPages=true');
    const pageUrl = calls[1];
    expect(pageUrl).toContain('collapse=urlkey');
    expect(pageUrl).toContain('pageSize=1');
    expect(pageUrl).toContain('page=0');
  });

  it('walks every page and returns slugs from all of them', async () => {
    const fetcher = {
      fetch: vi.fn(async (input: string | URL | Request) => {
        const url = String(input);
        if (url.includes('showNumPages=true')) {
          return new Response(JSON.stringify({ pages: 2, pageSize: 1, blocks: 2 }), { status: 200 });
        }
        if (url.includes('page=0')) {
          return new Response(JSON.stringify({ url: 'https://jobs.ashbyhq.com/anthropic' }) + '\n', {
            status: 200,
          });
        }
        // page=1
        return new Response(JSON.stringify({ url: 'https://jobs.ashbyhq.com/zapier' }) + '\n', {
          status: 200,
        });
      }),
    } as unknown as PoliteFetcher;

    const spec = ATS_HOSTS.find((h) => h.host === 'jobs.ashbyhq.com')!;
    const slugs = await discoverHostSlugs(fetcher, spec, 'CC-MAIN-TEST');

    expect(slugs).toEqual(new Set(['anthropic', 'zapier']));
  });

  it('skips a single failing page but still returns slugs from the pages that succeeded', async () => {
    const fetcher = {
      fetch: vi.fn(async (input: string | URL | Request) => {
        const url = String(input);
        if (url.includes('showNumPages=true')) {
          return new Response(JSON.stringify({ pages: 2, pageSize: 1, blocks: 2 }), { status: 200 });
        }
        if (url.includes('page=0')) {
          return new Response(JSON.stringify({ url: 'https://jobs.ashbyhq.com/anthropic' }) + '\n', {
            status: 200,
          });
        }
        // page=1: transient gateway failure
        return new Response('gateway timeout', { status: 504 });
      }),
    } as unknown as PoliteFetcher;

    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const spec = ATS_HOSTS.find((h) => h.host === 'jobs.ashbyhq.com')!;
    const slugs = await discoverHostSlugs(fetcher, spec, 'CC-MAIN-TEST');
    warn.mockRestore();

    // Did not throw, and page 0's slug survived even though page 1 failed.
    expect(slugs).toEqual(new Set(['anthropic']));
  });
});

describe('discoverSlugs resilience', () => {
  // A single host's numpages lookup failing (Common Crawl is flaky) must not
  // abort the whole run.
  it('skips a host whose CDX numpages query fails and keeps the others', async () => {
    const fetcher = {
      fetch: vi.fn(async (input: string | URL | Request) => {
        const url = String(input);
        // boards.greenhouse.io's numpages call fails; job-boards.greenhouse.io
        // and ashby each return one usable slug.
        if (url.includes('boards.greenhouse.io') && !url.includes('job-boards.greenhouse.io')) {
          return new Response('gateway timeout', { status: 504 });
        }
        if (url.includes('showNumPages=true')) {
          return new Response(JSON.stringify({ pages: 1, pageSize: 1, blocks: 1 }), { status: 200 });
        }
        if (url.includes('job-boards.greenhouse.io')) {
          return new Response(
            JSON.stringify({ url: 'https://job-boards.greenhouse.io/stripe/jobs/1' }) + '\n',
            { status: 200 },
          );
        }
        // ashby
        return new Response(JSON.stringify({ url: 'https://jobs.ashbyhq.com/ramp' }) + '\n', {
          status: 200,
        });
      }),
    } as unknown as PoliteFetcher;

    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const out = await discoverSlugs(fetcher, { crawlId: 'CC-MAIN-TEST' });
    warn.mockRestore();

    // The failing greenhouse host contributed nothing, but the run didn't
    // throw and still harvested slugs from the hosts that did answer.
    expect(out).toContainEqual({ platform: 'greenhouse', slug: 'stripe' });
    expect(out).toContainEqual({ platform: 'ashby', slug: 'ramp' });
  });
});
