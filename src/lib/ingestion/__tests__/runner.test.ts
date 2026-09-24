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
    listsWholeBoard: true,
    configFields: [],
    async fetchJobs(): Promise<IngestedJob[]> {
      return [];
    },
  };
  return { getAdapter: () => fakeAdapter };
});

import {
  coverageHealth,
  DEFAULT_LIMIT_PER_SOURCE,
  runIngestionForGlobalSources,
  splitForCap,
  upsertJobs,
} from '../runner';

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
 *   job_sources: `.select().is().eq().order().order().range()` to list,
 *                 `.update().eq()` to record per-source status
 *   companies   — `.select().eq().maybeSingle()` to resolve the employer a
 *                 source belongs to, once per source
 */
function mockSupabase(totalSources: number, nextDue: Record<number, string> = {}) {
  const allSources = Array.from({ length: totalSources }, (_, i) => ({
    ...fakeSourceRow(`s${i}`),
    next_due_at: nextDue[i] ?? null,
  }));
  const rangeCalls: Array<[number, number]> = [];
  const orderCalls: Array<[string, unknown]> = [];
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
      const range = vi.fn((from: number, to: number) => {
        rangeCalls.push([from, to]);
        return Promise.resolve({ data: allSources.slice(from, to + 1), error: null });
      });
      const ordered = {
        order: vi.fn((column: string, opts: unknown): unknown => {
          orderCalls.push([column, opts]);
          return ordered;
        }),
        range,
      };
      return {
        select: vi.fn(() => ({
          is: vi.fn(() => ({
            eq: vi.fn(() => ordered),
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
    orderCalls,
    companyLookups: () => companyLookups,
  };
}

describe('runIngestionForGlobalSources', () => {
  it('paginates past PostgREST\'s 1000-row response cap', async () => {
    // Verified live: with 1708 active global sources, a single ingest run
    // touched exactly 1000 of them — 708 were silently never processed.
    const { client, rangeCalls } = mockSupabase(1003);

    const { results, notReached } = await runIngestionForGlobalSources(client);

    expect(rangeCalls).toEqual([[0, 999], [1000, 1999]]);
    expect(results).toHaveLength(1003);
    expect(notReached).toBe(0);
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

    const { results } = await runIngestionForGlobalSources(client);

    expect(rangeCalls).toEqual([[0, 999]]);
    expect(results).toHaveLength(3);
  });

  it('asks for the boards fetched longest ago first, never-fetched at the front, in a stable order', async () => {
    const { client, orderCalls } = mockSupabase(3);

    await runIngestionForGlobalSources(client);

    expect(orderCalls).toEqual([
      ['last_run_at', { ascending: true, nullsFirst: true }],
      ['id', { ascending: true }],
    ]);
  });

  it('starts no board once the deadline has passed, and reports how many were left', async () => {
    const { client } = mockSupabase(5);
    // Each clock read moves a minute on. The first read (minute 0) picks the
    // boards that are due; then minutes 1 and 2 start two boards, and minute 3
    // is past the deadline.
    let minute = 0;
    const now = () => (minute++) * 60_000;

    const { results, notReached } = await runIngestionForGlobalSources(client, { deadline: 3 * 60_000, now });

    expect(results.map((r) => r.sourceId)).toEqual(['s0', 's1']);
    expect(notReached).toBe(3);
  });

  it('skips boards backing off until they are due, and counts them', async () => {
    const future = '2999-01-01T00:00:00Z';
    const past = '2000-01-01T00:00:00Z';
    const { client } = mockSupabase(4, { 1: future, 2: past });

    const { results, deferred, notReached } = await runIngestionForGlobalSources(client);

    expect(results.map((r) => r.sourceId)).toEqual(['s0', 's2', 's3']);
    expect(deferred).toBe(1);
    expect(notReached).toBe(0);
  });

  it('runs every board when no deadline is given', async () => {
    const { client } = mockSupabase(4);
    const { results, notReached } = await runIngestionForGlobalSources(client, { now: () => Number.MAX_SAFE_INTEGER });
    expect(results).toHaveLength(4);
    expect(notReached).toBe(0);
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

describe('coverageHealth', () => {
  it('counts active boards, healthy boards with no success in 72 hours, and failing ones', async () => {
    const queries: string[][] = [];
    const counts = [8575, 1111, 137];
    const builder = () => {
      const filters: string[] = [];
      queries.push(filters);
      const chain = {
        select: () => chain,
        is: (c: string, v: unknown) => (filters.push(`${c} is ${String(v)}`), chain),
        eq: (c: string, v: unknown) => (filters.push(`${c} = ${String(v)}`), chain),
        gt: (c: string, v: unknown) => (filters.push(`${c} > ${String(v)}`), chain),
        or: (f: string) => (filters.push(`or ${f}`), chain),
        then: (resolve: (r: { count: number; error: null }) => unknown) =>
          resolve({ count: counts[queries.indexOf(filters)], error: null }),
      };
      return chain;
    };
    const client = { from: () => builder() } as unknown as SupabaseClient<Database>;
    const now = Date.parse('2026-09-25T12:00:00Z');

    expect(await coverageHealth(client, now)).toEqual({ active: 8575, unverified: 1111, failing: 137 });
    expect(queries[1]).toContain('fail_streak = 0');
    expect(queries[1]).toContain('or last_success_at.is.null,last_success_at.lt.2026-09-22T12:00:00.000Z');
    expect(queries[2]).toContain('fail_streak > 0');
  });
});

describe('upsertJobs cleans text before storing', () => {
  it('sends no lone surrogates or NUL characters, whatever the board sent', async () => {
    let sent: Array<Record<string, unknown>> = [];
    const client = {
      rpc: vi.fn((_name: string, args: { p_jobs: Array<Record<string, unknown>> }) => {
        sent = args.p_jobs;
        return Promise.resolve({ data: 1, error: null });
      }),
    } as unknown as SupabaseClient<Database>;
    const dirty = { ...job(1), title: 'Recruiter \uD83D', description: 'AI in Recruitment \uD83D', location: 'Remote\u0000' };

    await upsertJobs(client, [dirty], null);

    expect(sent[0]).toMatchObject({ title: 'Recruiter ', description: 'AI in Recruitment ', location: 'Remote' });
    expect(() => JSON.parse(JSON.stringify(sent))).not.toThrow();
  });
});
