import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/db';
import { FetchError, type IngestedJob, type JobSourceAdapter, type JobSourceType } from '@/lib/types';
import type { Clock } from '../pool';

// Adapters that make their one request through ctx.fetch, so the pools' rate
// gates and 429 handling are exercised; they list no jobs.
vi.mock('../registry', () => {
  const make = (type: JobSourceType): JobSourceAdapter => ({
    type,
    label: type,
    description: type,
    keyless: true,
    listsWholeBoard: true,
    configFields: [],
    async fetchJobs(config, ctx): Promise<IngestedJob[]> {
      const res = await ctx.fetch(`https://${type}.test/${config.board}`);
      if (!res.ok) throw new FetchError(`${type}: status ${res.status}`, res.status);
      return [];
    },
  });
  const adapters = { greenhouse: make('greenhouse'), lever: make('lever') };
  return {
    getAdapter: (type: 'greenhouse' | 'lever') => adapters[type],
    ADAPTERS: adapters,
  };
});

const { runIngestionForGlobalSources } = await import('../runner');

type Row = Database['public']['Tables']['job_sources']['Row'];

function board(id: string, type: 'greenhouse' | 'lever'): Row {
  return {
    id,
    user_id: null,
    name: id,
    type,
    config: { board: id },
    active: true,
    last_run_at: null,
    last_run_status: null,
    last_run_message: null,
    last_run_job_count: null,
    last_success_at: null,
    last_listed_count: null,
    fail_streak: 0,
    first_error_at: null,
    next_due_at: null,
    close_held_at: null,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  };
}

/**
 * The calls a board makes with no jobs to write: list the sources, look up the
 * board's company, record the run. A board's writes run from the company
 * lookup to the recorded run, so that span measures how many write at once.
 */
function mockDb(sources: Row[]) {
  let writing = 0;
  let peakWriting = 0;
  const recorded: string[] = [];
  const client = {
    from: vi.fn((table: string) => {
      if (table === 'companies') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => {
                writing++;
                peakWriting = Math.max(peakWriting, writing);
                return { data: { id: 'company-1' }, error: null };
              },
            }),
          }),
        };
      }
      const ordered = {
        order: () => ordered,
        range: async (from: number, to: number) => ({ data: sources.slice(from, to + 1), error: null }),
      };
      return {
        select: () => ({ is: () => ({ eq: () => ordered }) }),
        update: () => ({
          eq: async (_col: string, id: string) => {
            await new Promise((r) => setTimeout(r, 1));
            recorded.push(id);
            writing = Math.max(0, writing - 1);
            return { data: null, error: null };
          },
        }),
      };
    }),
  };
  return {
    client: client as unknown as SupabaseClient<Database>,
    recorded,
    peakWriting: () => peakWriting,
  };
}

const instant: Clock = { now: () => 0, sleep: () => Promise.resolve() };

function answering(statusFor: (url: string) => number): typeof fetch {
  return (async (input: RequestInfo | URL) =>
    new Response('[]', { status: statusFor(String(input)) })) as typeof fetch;
}

const ok = answering(() => 200);

describe('runIngestionForGlobalSources with platform pools', () => {
  it('runs every due board, each through its platform gate, and reports each platform', async () => {
    const sources = [
      board('g1', 'greenhouse'),
      board('l1', 'lever'),
      board('g2', 'greenhouse'),
      board('g3', 'greenhouse'),
    ];
    const db = mockDb(sources);

    const run = await runIngestionForGlobalSources(db.client, {
      platforms: { greenhouse: { perSecond: 2, workers: 2 }, lever: { perSecond: 0.5, workers: 1 } },
      clock: instant,
      fetch: ok,
    });

    expect(run.results.map((r) => r.sourceId).sort()).toEqual(['g1', 'g2', 'g3', 'l1']);
    expect(run.results.every((r) => !r.error)).toBe(true);
    expect(run.notReached).toBe(0);
    // Time stands still, so greenhouse's three requests wait 0, 500 and 1000 ms
    // for their slots at 2 a second: 500 on average.
    expect(run.platforms).toEqual([
      { type: 'greenhouse', boards: 3, requests: 3, throttled: 0, perSecond: 2, tripped: false, avgSlotWaitMs: 500 },
      { type: 'lever', boards: 1, requests: 1, throttled: 0, perSecond: 0.5, tripped: false, avgSlotWaitMs: 0 },
    ]);
    expect(run.results.every((r) => typeof r.fetchMs === 'number' && typeof r.writeMs === 'number')).toBe(true);
  });

  it('keeps oldest-first order within a platform', async () => {
    const sources = ['g1', 'g2', 'g3', 'g4'].map((id) => board(id, 'greenhouse'));
    const db = mockDb(sources);

    await runIngestionForGlobalSources(db.client, {
      platforms: { greenhouse: { perSecond: 2, workers: 1 } },
      clock: instant,
      fetch: ok,
    });

    expect(db.recorded).toEqual(['g1', 'g2', 'g3', 'g4']);
  });

  it('lets no more boards write at once than there are write lanes', async () => {
    const sources = Array.from({ length: 12 }, (_, i) => board(`g${i}`, i % 3 === 0 ? 'lever' : 'greenhouse'));
    const db = mockDb(sources);

    const run = await runIngestionForGlobalSources(db.client, {
      platforms: { greenhouse: { perSecond: 100, workers: 6 }, lever: { perSecond: 100, workers: 4 } },
      writeLanes: 2,
      clock: instant,
      fetch: ok,
    });

    expect(run.results).toHaveLength(12);
    expect(db.peakWriting()).toBe(2);
  });

  it('stops a platform whose board keeps answering 429, and leaves the others running', async () => {
    const sources = [
      ...['l1', 'l2', 'l3', 'l4'].map((id) => board(id, 'lever')),
      ...['g1', 'g2'].map((id) => board(id, 'greenhouse')),
    ];
    const db = mockDb(sources);

    const run = await runIngestionForGlobalSources(db.client, {
      platforms: { greenhouse: { perSecond: 2, workers: 1 }, lever: { perSecond: 1, workers: 1 } },
      clock: instant,
      fetch: answering((url) => (url.includes('lever') ? 429 : 200)),
    });

    // Each lever board asks three times (two retries), so the fifth 429 in a
    // row, during the second board, trips the gate and the pool stops there.
    const lever = run.platforms?.find((p) => p.type === 'lever');
    expect(lever).toMatchObject({ boards: 2, requests: 6, throttled: 6, tripped: true });
    expect(run.results.filter((r) => r.type === 'lever').every((r) => r.status === 429)).toBe(true);
    expect(run.results.filter((r) => r.type === 'greenhouse').every((r) => !r.error)).toBe(true);
    expect(run.notReached).toBe(2);
  });

  it('starts no board anywhere once the deadline has passed', async () => {
    const sources = [board('g1', 'greenhouse'), board('l1', 'lever')];
    const db = mockDb(sources);

    const run = await runIngestionForGlobalSources(db.client, {
      platforms: { greenhouse: { perSecond: 2, workers: 1 }, lever: { perSecond: 1, workers: 1 } },
      clock: instant,
      fetch: ok,
      deadline: 100,
      now: () => 200,
    });

    expect(run.results).toEqual([]);
    expect(run.notReached).toBe(2);
  });

  it('fetches a type with no rate of its own gently, not at all-out speed', async () => {
    const db = mockDb([board('l1', 'lever')]);

    const run = await runIngestionForGlobalSources(db.client, {
      platforms: { greenhouse: { perSecond: 2, workers: 2 } },
      clock: instant,
      fetch: ok,
    });

    expect(run.platforms).toEqual([
      { type: 'lever', boards: 1, requests: 1, throttled: 0, perSecond: 0.5, tripped: false, avgSlotWaitMs: 0 },
    ]);
  });
});
