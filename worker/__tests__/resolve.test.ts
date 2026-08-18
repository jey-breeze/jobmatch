import { describe, expect, it, vi } from 'vitest';
import { validateBoard } from '../registry/resolve';
import type { PoliteFetcher } from '../fetch';

function fetcherReturning(res: Response): PoliteFetcher {
  return { fetch: vi.fn(async () => res) } as unknown as PoliteFetcher;
}

function fetcherThrowing(err: unknown): PoliteFetcher {
  return {
    fetch: vi.fn(async () => {
      throw err;
    }),
  } as unknown as PoliteFetcher;
}

describe('validateBoard', () => {
  it('maps a clean 404 to not_found', async () => {
    const fetcher = fetcherReturning(new Response('not found', { status: 404 }));
    const result = await validateBoard(fetcher, 'greenhouse', 'nosuchco');
    expect(result).toEqual({ outcome: 'not_found', openRoleCount: null });
  });

  it('maps a non-404 5xx to transient_error', async () => {
    const fetcher = fetcherReturning(new Response('server error', { status: 503 }));
    const result = await validateBoard(fetcher, 'greenhouse', 'somecorp');
    expect(result).toEqual({ outcome: 'transient_error', openRoleCount: null });
  });

  it('maps a 429 to transient_error', async () => {
    const fetcher = fetcherReturning(new Response('rate limited', { status: 429 }));
    const result = await validateBoard(fetcher, 'lever', 'somecorp');
    expect(result).toEqual({ outcome: 'transient_error', openRoleCount: null });
  });

  it('maps a thrown/network error to transient_error', async () => {
    const fetcher = fetcherThrowing(new Error('network blip'));
    const result = await validateBoard(fetcher, 'ashby', 'somecorp');
    expect(result).toEqual({ outcome: 'transient_error', openRoleCount: null });
  });

  it('maps malformed JSON on a 200 to transient_error', async () => {
    const res = new Response('not json{{{', { status: 200 });
    const fetcher = fetcherReturning(res);
    const result = await validateBoard(fetcher, 'greenhouse', 'somecorp');
    expect(result).toEqual({ outcome: 'transient_error', openRoleCount: null });
  });

  it('maps a valid 200 greenhouse response to valid with the open role count', async () => {
    const body = JSON.stringify({ jobs: [{ id: 1 }, { id: 2 }, { id: 3 }] });
    const fetcher = fetcherReturning(new Response(body, { status: 200 }));
    const result = await validateBoard(fetcher, 'greenhouse', 'stripe');
    expect(result).toEqual({ outcome: 'valid', openRoleCount: 3 });
  });

  it('maps a valid 200 lever response (array body) to valid with the open role count', async () => {
    const body = JSON.stringify([{ id: 'a' }, { id: 'b' }]);
    const fetcher = fetcherReturning(new Response(body, { status: 200 }));
    const result = await validateBoard(fetcher, 'lever', 'palantir');
    expect(result).toEqual({ outcome: 'valid', openRoleCount: 2 });
  });

  it('maps a valid 200 ashby response to valid with the open role count', async () => {
    const body = JSON.stringify({ jobs: [{ id: 1 }] });
    const fetcher = fetcherReturning(new Response(body, { status: 200 }));
    const result = await validateBoard(fetcher, 'ashby', 'ramp');
    expect(result).toEqual({ outcome: 'valid', openRoleCount: 1 });
  });

  it('treats a 200 with an unexpected shape as valid (the board still exists)', async () => {
    const body = JSON.stringify({ unexpected: true });
    const fetcher = fetcherReturning(new Response(body, { status: 200 }));
    const result = await validateBoard(fetcher, 'greenhouse', 'somecorp');
    expect(result).toEqual({ outcome: 'valid', openRoleCount: null });
  });
});
