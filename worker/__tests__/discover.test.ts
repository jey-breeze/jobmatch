import { describe, expect, it } from 'vitest';
import { extractSlug, ATS_HOSTS } from '../registry/discover';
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
