import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/db';
import { FetchError, type IngestedJob, type JobSourceAdapter } from '@/lib/types';

// One controllable whole-board adapter stands in for the registry.
const adapterState: { listsWholeBoard: boolean; jobs: IngestedJob[]; throws: Error | null } = {
  listsWholeBoard: true,
  jobs: [],
  throws: null,
};
vi.mock('../registry', () => {
  const adapter: JobSourceAdapter = {
    type: 'greenhouse',
    label: 'fake',
    description: 'fake',
    keyless: true,
    get listsWholeBoard() {
      return adapterState.listsWholeBoard;
    },
    configFields: [],
    async fetchJobs() {
      if (adapterState.throws) throw adapterState.throws;
      return adapterState.jobs;
    },
  };
  return { getAdapter: () => adapter, ADAPTERS: { greenhouse: adapter } };
});

const { listedFingerprints, parseCloseMode, runOneSource, wholeBoardTypes } = await import('../runner');

type Source = Database['public']['Tables']['job_sources']['Row'];
type CloseRow = { open_owned: number; would_close: number; closed: number; held: boolean; remaining: number };

function source(overrides: Partial<Source> = {}): Source {
  return {
    id: 'src-1',
    user_id: null,
    name: 'acme (greenhouse)',
    type: 'greenhouse',
    config: {},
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
    ...overrides,
  };
}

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
    posted_at: '2026-09-01T00:00:00Z',
  };
}

/** A database fake: the RPCs a board run makes, and the job_sources update it records. */
function fakeDb(opts: { closeReplies?: CloseRow[]; ingestError?: string; closeError?: string } = {}) {
  const closeCalls: Array<{ p_fingerprints: string[]; p_dry_run: boolean }> = [];
  const updates: Array<Record<string, unknown>> = [];
  const replies = [...(opts.closeReplies ?? [])];
  const client = {
    from: vi.fn((table: string) => {
      if (table === 'companies') {
        return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { id: 'company-1' }, error: null }) }) }) };
      }
      return {
        update: (u: Record<string, unknown>) => ({
          eq: async () => {
            updates.push(u);
            return { error: null };
          },
        }),
      };
    }),
    rpc: vi.fn(async (name: string, args: Record<string, unknown>) => {
      if (name === 'ingest_jobs') {
        return opts.ingestError ? { data: null, error: { message: opts.ingestError } } : { data: 0, error: null };
      }
      if (name === 'touch_jobs') return { data: 0, error: null };
      if (name === 'close_board_unlisted') {
        closeCalls.push(args as { p_fingerprints: string[]; p_dry_run: boolean });
        if (opts.closeError) return { data: null, error: { message: opts.closeError } };
        const reply = replies.shift() ?? { open_owned: 0, would_close: 0, closed: 0, held: false, remaining: 0 };
        return { data: [reply], error: null };
      }
      throw new Error(`unexpected rpc ${name}`);
    }),
  };
  return { client: client as unknown as SupabaseClient<Database>, closeCalls, updates };
}

beforeEach(() => {
  adapterState.listsWholeBoard = true;
  adapterState.jobs = [job(1), job(2), job(3)];
  adapterState.throws = null;
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('closing a board by its listing', () => {
  it('in shadow mode, asks once in dry-run with every listed posting and closes nothing', async () => {
    const db = fakeDb({ closeReplies: [{ open_owned: 10, would_close: 4, closed: 0, held: false, remaining: 4 }] });

    const result = await runOneSource(db.client, source(), 500, { closeMode: 'shadow' });

    expect(db.closeCalls).toHaveLength(1);
    expect(db.closeCalls[0].p_dry_run).toBe(true);
    expect(db.closeCalls[0].p_fingerprints).toEqual(listedFingerprints(adapterState.jobs));
    expect(result.close).toEqual({ mode: 'shadow', openOwned: 10, wouldClose: 4, closed: 0, held: false });
    expect(String(db.updates[0].last_run_message)).toContain('Would close 4 no longer listed (shadow).');
  });

  it('switched on, keeps calling while the capped close leaves some behind', async () => {
    const db = fakeDb({
      closeReplies: [
        { open_owned: 900, would_close: 700, closed: 500, held: false, remaining: 200 },
        { open_owned: 400, would_close: 200, closed: 200, held: false, remaining: 0 },
      ],
    });

    const result = await runOneSource(db.client, source(), 500, { closeMode: 'on' });

    expect(db.closeCalls.map((c) => c.p_dry_run)).toEqual([false, false]);
    expect(result.close).toEqual({ mode: 'on', openOwned: 900, wouldClose: 700, closed: 700, held: false });
  });

  it('stops at a held mass close', async () => {
    const db = fakeDb({ closeReplies: [{ open_owned: 40, would_close: 40, closed: 0, held: true, remaining: 40 }] });

    const result = await runOneSource(db.client, source(), 500, { closeMode: 'on' });

    expect(db.closeCalls).toHaveLength(1);
    expect(result.close?.held).toBe(true);
    expect(String(db.updates[0].last_run_message)).toContain('Held a close of 40 of 40 open jobs');
  });

  it('closes nothing when a write for the board failed', async () => {
    const db = fakeDb({ ingestError: 'statement timeout' });

    const result = await runOneSource(db.client, source(), 500, { closeMode: 'on' });

    expect(db.closeCalls).toHaveLength(0);
    expect(result.error).toContain('statement timeout');
  });

  it('closes nothing when the fetch failed, and records the status and the streak', async () => {
    adapterState.throws = new FetchError('Greenhouse: request failed with status 404 for board "acme"', 404);
    const db = fakeDb();

    const result = await runOneSource(
      db.client,
      source({ fail_streak: 2, first_error_at: '2026-09-20T00:00:00Z' }),
      500,
      { closeMode: 'on' },
    );

    expect(db.closeCalls).toHaveLength(0);
    expect(result.status).toBe(404);
    expect(db.updates[0]).toMatchObject({ last_run_status: 'error', fail_streak: 3, first_error_at: '2026-09-20T00:00:00Z' });
  });

  it('starts a failure streak on the first error', async () => {
    adapterState.throws = new Error('socket hang up');
    const db = fakeDb();

    const result = await runOneSource(db.client, source(), 500, { closeMode: 'on' });

    expect(result.status).toBeUndefined();
    expect(db.updates[0]).toMatchObject({ fail_streak: 1 });
    expect(typeof db.updates[0].first_error_at).toBe('string');
  });

  it('never closes for a source a user added', async () => {
    const db = fakeDb();
    await runOneSource(db.client, source({ user_id: 'user-1' }), 500, { closeMode: 'on' });
    expect(db.closeCalls).toHaveLength(0);
  });

  it('never closes for a source that does not return its whole board', async () => {
    adapterState.listsWholeBoard = false;
    const db = fakeDb();
    await runOneSource(db.client, source(), 500, { closeMode: 'on' });
    expect(db.closeCalls).toHaveLength(0);
  });

  it('never closes when closing is off, which is the default', async () => {
    const db = fakeDb();
    await runOneSource(db.client, source(), 500);
    await runOneSource(db.client, source(), 500, { closeMode: 'off' });
    expect(db.closeCalls).toHaveLength(0);
  });

  it('reports a failed close without failing the board', async () => {
    const db = fakeDb({ closeError: 'canceling statement due to statement timeout' });

    const result = await runOneSource(db.client, source(), 500, { closeMode: 'on' });

    expect(result.error).toBeUndefined();
    expect(result.close?.error).toContain('statement timeout');
    expect(db.updates[0]).toMatchObject({ last_run_status: 'ok', fail_streak: 0 });
    expect(String(db.updates[0].last_run_message)).toContain('Closing failed');
  });

  it('records a successful run: last success, listed count, and a cleared streak', async () => {
    const db = fakeDb();

    await runOneSource(db.client, source({ fail_streak: 4, first_error_at: '2026-09-20T00:00:00Z' }), 500, { closeMode: 'shadow' });

    expect(db.updates[0]).toMatchObject({ last_run_status: 'ok', last_listed_count: 3, fail_streak: 0, first_error_at: null });
    expect(db.updates[0].last_success_at).toBe(db.updates[0].last_run_at);
  });
});

describe('listedFingerprints', () => {
  it('counts each listed posting once and skips ones missing a title or company', () => {
    const untitled = { ...job(9), title: ' ' };
    expect(listedFingerprints([job(1), job(1), job(2), untitled])).toHaveLength(2);
  });
});

describe('close mode and whole-board types', () => {
  it('reads the mode, defaulting to shadow for anything unrecognised', () => {
    expect(parseCloseMode('on')).toBe('on');
    expect(parseCloseMode('off')).toBe('off');
    expect(parseCloseMode('shadow')).toBe('shadow');
    expect(parseCloseMode(undefined)).toBe('shadow');
    expect(parseCloseMode('ON')).toBe('shadow');
  });

  it('lists the source types whose adapters return whole boards', () => {
    expect(wholeBoardTypes()).toEqual(['greenhouse']);
  });
});
