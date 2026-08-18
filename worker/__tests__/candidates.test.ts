import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/db';
import { processCandidates } from '../registry/candidates';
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
    const result = await processCandidates(client, fetcher, [], candidates);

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
    const result = await processCandidates(client, fetcher, [], candidates);

    expect(inserts).toHaveLength(1);
    expect(inserts[0].table).toBe('companies');
    expect(inserts[0].payload).toMatchObject({
      ats_platform: 'greenhouse',
      ats_slug: 'nosuchco',
      resolution_status: 'unreachable',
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
    const result = await processCandidates(client, fetcher, [], candidates);

    expect(inserts).toHaveLength(1);
    expect(inserts[0].payload).toMatchObject({
      ats_platform: 'greenhouse',
      ats_slug: 'realco',
      resolution_status: 'resolved',
    });
    expect(result.dead).toBe(0);
    expect(result.transient).toBe(0);
    expect(result.valid).toBe(1);
    expect(result.results).toEqual([
      { platform: 'greenhouse', slug: 'realco', outcome: 'valid' },
    ]);
  });
});
