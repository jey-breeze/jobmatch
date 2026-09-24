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

import { DEFAULT_LIMIT_PER_SOURCE, runIngestionForGlobalSources, splitForCap, upsertJobs } from '../runner';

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

/**
 * Chainable stand-in for the calls a run makes:
 *   job_sources — `.select().is().eq().range()` to list, `.update().eq()` to
 *                 record per-source status
 *   companies   — `.select().eq().maybeSingle()` to resolve the employer a
 *                 source belongs to, once per source
 */
function mockSupabase(totalSources: number) {
  const allSources = Array.from({ length: totalSources }, (_, i) => fakeSourceRow(`s${i}`));
  const rangeCalls: Array<[number, number]> = [];
  let companyLookups = 0;

  const client = {
    from: vi.fn((table: string) => {
      if (table === 'companies') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              maybeSingle: vi.fn(() => {
                companyLookups++;
                return Promise.resolve({ data: { id: 'company-1' }, error: null });
              }),
            })),
          })),
        };
      }
      return {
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
      };
    }),
  };
  return {
    client: client as unknown as SupabaseClient<Database>,
    rangeCalls,
    companyLookups: () => companyLookups,
  };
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

  // One indexed lookup per source, not per job — a source returning 500 jobs
  // must not make 500 round trips to learn the same company.
  it('resolves the company once per source', async () => {
    const { client, companyLookups } = mockSupabase(3);

    await runIngestionForGlobalSources(client);

    expect(companyLookups()).toBe(3);
  });

  it('makes only one request when there are fewer sources than the page size', async () => {
    const { client, rangeCalls } = mockSupabase(3);

    const results = await runIngestionForGlobalSources(client);

    expect(rangeCalls).toEqual([[0, 999]]);
    expect(results).toHaveLength(3);
  });
});

function job(i: number): IngestedJob {
  return {
    source_type: 'greenhouse',
    source_name: 'acme',
    external_id: String(i),
    title: `Role ${i}`,
    company: 'Acme',
    location: 'Remote',
    remote_mode: 'remote',
    salary_min: null,
    salary_max: null,
    salary_currency: null,
    description: 'A role.',
    url: `https://example.com/jobs/${i}`,
    posted_at: new Date(Date.UTC(2026, 8, 1) + i * 60_000).toISOString(),
  };
}

describe('the per-source cap', () => {
  it('is 500 postings a run', () => {
    expect(DEFAULT_LIMIT_PER_SOURCE).toBe(500);
  });

  it('inserts the newest 500 of a bigger board and only keeps the rest open', () => {
    const jobs = Array.from({ length: 620 }, (_, i) => job(i));
    const { insert, touch } = splitForCap(jobs, DEFAULT_LIMIT_PER_SOURCE);
    expect(insert).toHaveLength(500);
    expect(touch).toHaveLength(120);
    // Newest first: the latest posting is inserted, the oldest only touched.
    expect(insert[0].external_id).toBe('619');
    expect(touch.at(-1)?.external_id).toBe('0');
  });
});

describe('upsertJobs', () => {
  it('writes a big board in chunks of 200 and adds up what each inserted', async () => {
    const calls: number[] = [];
    const client = {
      rpc: vi.fn((_name: string, args: { p_jobs: unknown[] }) => {
        calls.push(args.p_jobs.length);
        return Promise.resolve({ data: args.p_jobs.length - 1, error: null });
      }),
    } as unknown as SupabaseClient<Database>;

    const inserted = await upsertJobs(client, Array.from({ length: 500 }, (_, i) => job(i)), null);

    expect(calls).toEqual([200, 200, 100]);
    expect(inserted).toBe(497);
  });

  it('stops at the first failed chunk', async () => {
    let n = 0;
    const client = {
      rpc: vi.fn(() => Promise.resolve(n++ === 1 ? { data: null, error: { message: 'timeout' } } : { data: 200, error: null })),
    } as unknown as SupabaseClient<Database>;

    await expect(upsertJobs(client, Array.from({ length: 500 }, (_, i) => job(i)), null)).rejects.toThrow(
      'ingest_jobs failed: timeout',
    );
    expect(n).toBe(2);
  });
});
