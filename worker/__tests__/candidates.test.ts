import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/db';
import { existingSlugs, processCandidates } from '../registry/candidates';
import type { PoliteFetcher } from '../fetch';
import type { DiscoveredSlug } from '../registry/discover';

/** Minimal Supabase mock covering the `.from('companies').insert(...)` chain
 * processCandidates actually uses. Records every insert call by table name. */
function mockSupabase() {
  const inserts: Array<{ table: string; payload: unknown }> = [];
  const client = {
    from: vi.fn((table: string) => ({
      insert: vi.fn((payload: unknown) => {
        inserts.push({ table, payload });
        return Promise.resolve({ error: null, data: null });
      }),
    })),
  };
  return { client: client as unknown as SupabaseClient<Database>, inserts };
}

describe('processCandidates', () => {
  it('does not insert and counts as transient (not dead) when the board probe is a transient failure', async () => {
    const { client, inserts } = mockSupabase();
    // 503 from the greenhouse probe -> validateBoard returns transient_error.
    const fetcher = {
      fetch: vi.fn(async () => new Response('gateway timeout', { status: 503 })),
    } as unknown as PoliteFetcher;

    const candidates: DiscoveredSlug[] = [{ platform: 'greenhouse', slug: 'flakyco' }];
    const result = await processCandidates(client, fetcher, [], candidates, 'discover');

    expect(inserts).toHaveLength(0);
    expect(result.dead).toBe(0);
    expect(result.transient).toBe(1);
    expect(result.valid).toBe(0);
    expect(result.results).toEqual([
      { platform: 'greenhouse', slug: 'flakyco', outcome: 'transient_error' },
    ]);
  });

  it('inserts an unreachable companies row and counts as dead when the board probe 404s', async () => {
    const { client, inserts } = mockSupabase();
    const fetcher = {
      fetch: vi.fn(async () => new Response('not found', { status: 404 })),
    } as unknown as PoliteFetcher;

    const candidates: DiscoveredSlug[] = [{ platform: 'greenhouse', slug: 'nosuchco' }];
    const result = await processCandidates(client, fetcher, [], candidates, 'seed');

    expect(inserts).toHaveLength(1);
    expect(inserts[0].table).toBe('companies');
    expect(inserts[0].payload).toMatchObject({
      ats_platform: 'greenhouse',
      ats_slug: 'nosuchco',
      resolution_status: 'unreachable',
      discovered_via: 'seed',
    });
    expect(result.dead).toBe(1);
    expect(result.transient).toBe(0);
    expect(result.valid).toBe(0);
    expect(result.results).toEqual([
      { platform: 'greenhouse', slug: 'nosuchco', outcome: 'not_found' },
    ]);
  });

  it('inserts a resolved companies row and counts as valid when the board probe succeeds', async () => {
    const { client, inserts } = mockSupabase();
    const fetcher = {
      fetch: vi.fn(
        async () => new Response(JSON.stringify({ jobs: [{ id: 1 }] }), { status: 200 }),
      ),
    } as unknown as PoliteFetcher;

    const candidates: DiscoveredSlug[] = [{ platform: 'greenhouse', slug: 'realco' }];
    const result = await processCandidates(client, fetcher, [], candidates, 'seed_list');

    expect(inserts).toHaveLength(1);
    expect(inserts[0].payload).toMatchObject({
      ats_platform: 'greenhouse',
      ats_slug: 'realco',
      resolution_status: 'resolved',
      discovered_via: 'seed_list',
    });
    expect(result.dead).toBe(0);
    expect(result.transient).toBe(0);
    expect(result.valid).toBe(1);
    expect(result.results).toEqual([
      { platform: 'greenhouse', slug: 'realco', outcome: 'valid' },
    ]);
  });
});

/** Chainable `.from().select().not().range()` mock, one queued page per call. */
function mockPaginatedSupabase(pages: Array<Array<{ ats_platform: string; ats_slug: string }>>) {
  const ranges: Array<[number, number]> = [];
  let call = 0;
  const client = {
    from: vi.fn(() => ({
      select: vi.fn(() => ({
        not: vi.fn(() => ({
          range: vi.fn((from: number, to: number) => {
            ranges.push([from, to]);
            const data = pages[call] ?? [];
            call++;
            return Promise.resolve({ data, error: null });
          }),
        })),
      })),
    })),
  };
  return { client: client as unknown as SupabaseClient<Database>, ranges };
}

describe('existingSlugs', () => {
  it('paginates past PostgREST\'s 1000-row response cap', async () => {
    // Verified live: with 1866 real rows, an unpaginated select returned
    // exactly 1000 — silently truncated, not an error. A first page at
    // exactly the cap must trigger a second request; anything less would
    // have missed real companies (which is exactly what happened).
    const page1 = Array.from({ length: 1000 }, (_, i) => ({
      ats_platform: 'greenhouse',
      ats_slug: `co${i}`,
    }));
    const page2 = [
      { ats_platform: 'lever', ats_slug: 'extra1' },
      { ats_platform: 'lever', ats_slug: 'extra2' },
      { ats_platform: 'lever', ats_slug: 'extra3' },
    ];
    const { client, ranges } = mockPaginatedSupabase([page1, page2]);

    const result = await existingSlugs(client);

    expect(ranges).toEqual([[0, 999], [1000, 1999]]);
    expect(result.size).toBe(1003);
    expect(result.has('greenhouse:co0')).toBe(true);
    expect(result.has('greenhouse:co999')).toBe(true);
    expect(result.has('lever:extra3')).toBe(true);
  });

  it('makes only one request when there are fewer rows than the page size', async () => {
    const { client, ranges } = mockPaginatedSupabase([
      [{ ats_platform: 'ashby', ats_slug: 'ramp' }],
    ]);

    const result = await existingSlugs(client);

    expect(ranges).toEqual([[0, 999]]);
    expect(result).toEqual(new Set(['ashby:ramp']));
  });
});
