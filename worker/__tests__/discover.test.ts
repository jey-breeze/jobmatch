import { describe, expect, it, vi } from 'vitest';
import { extractSlug, ATS_HOSTS, discoverSlugs } from '../registry/discover';
import type { PoliteFetcher } from '../fetch';
import { backoffDelayMs, throttleWaitMs } from '../fetch';

const greenhouseReserved = ATS_HOSTS.find((h) => h.host === 'boards.greenhouse.io')!.reserved;
const leverReserved = ATS_HOSTS.find((h) => h.host === 'jobs.lever.co')!.reserved;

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

describe('discoverSlugs resilience', () => {
  // A single host 504-ing (Common Crawl is flaky) must not abort the whole run.
  it('skips a host whose CDX query fails and keeps the others', async () => {
    const fetcher = {
      fetch: vi.fn(async (input: string | URL | Request) => {
        const url = String(input);
        // greenhouse hosts fail; everything else returns one usable slug.
        if (url.includes('boards.greenhouse.io') || url.includes('job-boards.greenhouse.io')) {
          return new Response('gateway timeout', { status: 504 });
        }
        if (url.includes('jobs.lever.co')) {
          return new Response(JSON.stringify({ url: 'https://jobs.lever.co/palantir/role' }) + '\n', {
            status: 200,
          });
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

    // Greenhouse skipped; lever + ashby still harvested.
    expect(out.some((d) => d.platform === 'greenhouse')).toBe(false);
    expect(out).toContainEqual({ platform: 'lever', slug: 'palantir' });
    expect(out).toContainEqual({ platform: 'ashby', slug: 'ramp' });
  });
});
