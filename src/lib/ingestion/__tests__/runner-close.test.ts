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

const {
  backoffDays,
  classifyFailure,
  isGone,
  isStatementTimeout,
  listedFingerprints,
  parseCloseMode,
  runOneSource,
  wholeBoardTypes,
} = await import('../runner');
const { UnreadableBoardError } = await import('@/lib/types');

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
function fakeDb(
  opts: {
    closeReplies?: CloseRow[];
    ingestError?: string;
    /** Errors for successive ingest_jobs calls, one each; then it succeeds. */
    ingestErrorsOnce?: string[];
    closeError?: string;
    goneReplies?: Array<{ open_owned: number; closed: number; remaining: number }>;
  } = {},
) {
  const closeCalls: Array<{ p_fingerprints: string[]; p_dry_run: boolean }> = [];
  const goneCalls: Array<{ p_dry_run: boolean }> = [];
  const goneReplies = [...(opts.goneReplies ?? [])];
  const updates: Array<Record<string, unknown>> = [];
  const replies = [...(opts.closeReplies ?? [])];
  const ingestErrorsOnce = [...(opts.ingestErrorsOnce ?? [])];
  const ingestCalls = { count: 0 };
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
        ingestCalls.count++;
        const once = ingestErrorsOnce.shift();
        if (once) return { data: null, error: { message: once } };
        return opts.ingestError ? { data: null, error: { message: opts.ingestError } } : { data: 0, error: null };
      }
      if (name === 'touch_jobs') return { data: 0, error: null };
      if (name === 'close_board_unlisted') {
        closeCalls.push(args as { p_fingerprints: string[]; p_dry_run: boolean });
        if (opts.closeError) return { data: null, error: { message: opts.closeError } };
        const reply = replies.shift() ?? { open_owned: 0, would_close: 0, closed: 0, held: false, remaining: 0 };
        return { data: [reply], error: null };
      }
      if (name === 'close_board_gone') {
        goneCalls.push(args as { p_dry_run: boolean });
        return { data: [goneReplies.shift() ?? { open_owned: 0, closed: 0, remaining: 0 }], error: null };
      }
      throw new Error(`unexpected rpc ${name}`);
    }),
  };
  return { client: client as unknown as SupabaseClient<Database>, closeCalls, goneCalls, updates, ingestCalls };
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

const DAY = 86_400_000;
const daysAgo = (n: number) => new Date(Date.now() - n * DAY).toISOString();

describe('failures: definite or transient', () => {
  it('treats 404 and 410 as not found, 403 and unreadable boards as refused, the rest as transient', () => {
    expect(classifyFailure(new FetchError('x', 404))).toBe('not_found');
    expect(classifyFailure(new FetchError('x', 410))).toBe('not_found');
    expect(classifyFailure(new FetchError('x', 403))).toBe('refused');
    expect(classifyFailure(new UnreadableBoardError('x'))).toBe('refused');
    expect(classifyFailure(new FetchError('x', 500))).toBe('transient');
    expect(classifyFailure(new FetchError('x', 429))).toBe('transient');
    expect(classifyFailure(new Error('ingest_jobs failed: canceling statement due to statement timeout'))).toBe('transient');
  });

  it('calls a board gone after three 404 runs spanning five days, or fourteen days of refusals', () => {
    const now = Date.parse('2026-09-25T12:00:00Z');
    const before = (days: number) => new Date(now - days * DAY).toISOString();
    expect(isGone('not_found', 3, before(5), now)).toBe(true);
    expect(isGone('not_found', 2, before(9), now)).toBe(false);
    expect(isGone('not_found', 5, before(4), now)).toBe(false);
    expect(isGone('refused', 2, before(14), now)).toBe(true);
    expect(isGone('refused', 9, before(13), now)).toBe(false);
    expect(isGone('transient', 50, before(60), now)).toBe(false);
  });

  it('backs off a failing board: next run, then 2, 4 and 7 days', () => {
    expect([1, 2, 3, 4, 9].map(backoffDays)).toEqual([0, 2, 4, 7, 7]);
  });
});

describe('a board that is gone', () => {
  const failingSource = source({ fail_streak: 2, first_error_at: daysAgo(6) });

  it('switched on, closes all its open jobs past the mass-close hold, and rechecks in a week', async () => {
    adapterState.throws = new FetchError('Greenhouse: request failed with status 404 for board "acme"', 404);
    const db = fakeDb({ goneReplies: [{ open_owned: 620, closed: 500, remaining: 120 }, { open_owned: 120, closed: 120, remaining: 0 }] });

    const result = await runOneSource(db.client, failingSource, 500, { closeMode: 'on' });

    expect(result.gone).toBe(true);
    expect(db.goneCalls.map((c) => c.p_dry_run)).toEqual([false, false]);
    expect(result.close).toMatchObject({ mode: 'on', openOwned: 620, closed: 620 });
    expect(String(db.updates[0].last_run_message)).toContain('Board gone');
    expect(String(db.updates[0].last_run_message)).toContain('Closed its 620 open jobs.');
    const due = Date.parse(String(db.updates[0].next_due_at));
    expect(Math.round((due - Date.now()) / DAY)).toBe(7);
  });

  it('in shadow mode only counts its jobs', async () => {
    adapterState.throws = new FetchError('404', 404);
    const db = fakeDb({ goneReplies: [{ open_owned: 12, closed: 0, remaining: 12 }] });

    const result = await runOneSource(db.client, failingSource, 500, { closeMode: 'shadow' });

    expect(db.goneCalls.map((c) => c.p_dry_run)).toEqual([true]);
    expect(result.close).toMatchObject({ mode: 'shadow', wouldClose: 12, closed: 0 });
  });

  it('with closing off, closes nothing but still waits a week before rechecking', async () => {
    adapterState.throws = new FetchError('404', 404);
    const db = fakeDb();

    const result = await runOneSource(db.client, failingSource, 500);

    expect(result.gone).toBe(true);
    expect(db.goneCalls).toHaveLength(0);
    expect(Math.round((Date.parse(String(db.updates[0].next_due_at)) - Date.now()) / DAY)).toBe(7);
  });

  it('is not declared on transient failures, however long the streak; those only back off', async () => {
    adapterState.throws = new FetchError('Greenhouse: request failed with status 503', 503);
    const db = fakeDb();

    const result = await runOneSource(db.client, source({ fail_streak: 9, first_error_at: daysAgo(30) }), 500, { closeMode: 'on' });

    expect(result.gone).toBeUndefined();
    expect(db.goneCalls).toHaveLength(0);
    expect(Math.round((Date.parse(String(db.updates[0].next_due_at)) - Date.now()) / DAY)).toBe(7);
  });

  it('a first failure is retried on the next run, and a success clears the backoff', async () => {
    adapterState.throws = new FetchError('503', 503);
    const failed = fakeDb();
    await runOneSource(failed.client, source(), 500, { closeMode: 'on' });
    expect(failed.updates[0].next_due_at).toBeNull();

    adapterState.throws = null;
    const ok = fakeDb();
    await runOneSource(ok.client, source({ fail_streak: 3, next_due_at: daysAgo(1) }), 500, { closeMode: 'on' });
    expect(ok.updates[0]).toMatchObject({ next_due_at: null, fail_streak: 0 });
  });
});

describe('retrying writes after a database timeout', () => {
  const TIMEOUT = 'canceling statement due to statement timeout';

  it('retries the posting writes once, then closes and records the board as usual', async () => {
    const db = fakeDb({
      ingestErrorsOnce: [TIMEOUT],
      closeReplies: [{ open_owned: 5, would_close: 1, closed: 1, held: false, remaining: 0 }],
    });

    const result = await runOneSource(db.client, source(), 500, { closeMode: 'on' });

    expect(db.ingestCalls.count).toBe(2);
    expect(result.error).toBeUndefined();
    expect(result.writeRetried).toBe(true);
    // The close runs once, after the writes succeed: a second call in one run
    // would count as the second fetch confirming a held mass close.
    expect(db.closeCalls).toHaveLength(1);
    expect(db.updates.at(-1)).toMatchObject({ last_run_status: 'ok', fail_streak: 0 });
  });

  it('gives up after the second timeout: the board fails as transient and closes nothing', async () => {
    const db = fakeDb({ ingestErrorsOnce: [TIMEOUT, TIMEOUT] });

    const result = await runOneSource(db.client, source(), 500, { closeMode: 'on' });

    expect(db.ingestCalls.count).toBe(2);
    expect(result.error).toContain('statement timeout');
    expect(db.closeCalls).toHaveLength(0);
    expect(db.updates.at(-1)).toMatchObject({ last_run_status: 'error', fail_streak: 1, next_due_at: null });
  });

  it('does not retry other database errors', async () => {
    const db = fakeDb({ ingestErrorsOnce: ['permission denied for function ingest_jobs'] });

    const result = await runOneSource(db.client, source(), 500, { closeMode: 'on' });

    expect(db.ingestCalls.count).toBe(1);
    expect(result.error).toContain('permission denied');
    expect(result.writeRetried).toBeUndefined();
  });

  it('recognises the timeout by its message', () => {
    expect(isStatementTimeout(new Error(`ingest_jobs failed: ${TIMEOUT}`))).toBe(true);
    expect(isStatementTimeout(new Error('ingest_jobs failed: deadlock detected'))).toBe(false);
    expect(isStatementTimeout('statement timeout')).toBe(false);
  });
});
