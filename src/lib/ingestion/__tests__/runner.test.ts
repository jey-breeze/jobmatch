import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/db';
import type { IngestedJob, JobSourceAdapter } from '@/lib/types';

// Stub the adapter registry so runOneSource resolves instantly with zero jobs
// — this test is about proving every SOURCE gets processed (pagination), not
// about adapter fetch logic, which is covered elsewhere.
vi.mock('../registry', () => {
  const fakeAdapter: JobSourceAdapter = {
    type: 'greenhouse',
    label: 'fake',
    description: 'fake',
    keyless: true,
    configFields: [],
    async fetchJobs(): Promise<IngestedJob[]> {
      return [];
    },
  };
  return { getAdapter: () => fakeAdapter };
});

import { runIngestionForGlobalSources } from '../runner';

type JobSourceRow = Database['public']['Tables']['job_sources']['Row'];

function fakeSourceRow(id: string): JobSourceRow {
  return {
    id,
    user_id: null,
    name: `source-${id}`,
    type: 'greenhouse',
    config: {},
    active: true,
    last_run_at: null,
    last_run_status: null,
    last_run_message: null,
    last_run_job_count: null,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  } as JobSourceRow;
}

/** Chainable `.from('job_sources').select().is().eq().range()` (list) and
 * `.from('job_sources').update().eq()` (per-source status write) mock. */
function mockSupabase(totalSources: number) {
  const allSources = Array.from({ length: totalSources }, (_, i) => fakeSourceRow(`s${i}`));
  const rangeCalls: Array<[number, number]> = [];

  const client = {
    from: vi.fn(() => ({
      select: vi.fn(() => ({
        is: vi.fn(() => ({
          eq: vi.fn(() => ({
            range: vi.fn((from: number, to: number) => {
              rangeCalls.push([from, to]);
              return Promise.resolve({ data: allSources.slice(from, to + 1), error: null });
            }),
          })),
        })),
      })),
      update: vi.fn(() => ({
        eq: vi.fn(() => Promise.resolve({ data: null, error: null })),
      })),
    })),
  };
  return { client: client as unknown as SupabaseClient<Database>, rangeCalls };
}

describe('runIngestionForGlobalSources', () => {
  it('paginates past PostgREST\'s 1000-row response cap', async () => {
    // Verified live: with 1708 active global sources, a single ingest run
    // touched exactly 1000 of them — 708 were silently never processed.
    const { client, rangeCalls } = mockSupabase(1003);

    const results = await runIngestionForGlobalSources(client);

    expect(rangeCalls).toEqual([[0, 999], [1000, 1999]]);
    expect(results).toHaveLength(1003);
    expect(results.every((r) => !r.error)).toBe(true);
  });

  it('makes only one request when there are fewer sources than the page size', async () => {
    const { client, rangeCalls } = mockSupabase(3);

    const results = await runIngestionForGlobalSources(client);

    expect(rangeCalls).toEqual([[0, 999]]);
    expect(results).toHaveLength(3);
  });
});
