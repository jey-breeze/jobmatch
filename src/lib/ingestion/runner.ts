import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database, Json } from '@/lib/db';
import {
  FetchError,
  isJobSourceType,
  UnreadableBoardError,
  type IngestedJob,
  type JobSourceAdapter,
  type JobSourceType,
} from '@/lib/types';
import { dealbreakerFlags } from '@/lib/matching/features';
import { extractJobFacts } from './job-facts';
import { fingerprint, storableText } from './normalize';
import { gatedFetch, RateGate, realClock, runPool, Semaphore, type Clock } from './pool';
import { ADAPTERS, getAdapter } from './registry';

/**
 * Whether a run closes the jobs a board no longer lists (docs/INGEST-PLAN.md):
 * `off` never, `shadow` works out what it would close and only reports it,
 * `on` closes them.
 */
export const CLOSE_MODES = ['off', 'shadow', 'on'] as const;
export type CloseMode = (typeof CLOSE_MODES)[number];

export function parseCloseMode(value: string | undefined): CloseMode {
  return (CLOSE_MODES as readonly string[]).includes(value ?? '') ? (value as CloseMode) : 'shadow';
}

/** What closing did for one board. */
export interface BoardClose {
  mode: 'shadow' | 'on';
  /** The board's open jobs before this run's close. */
  openOwned: number;
  /** Jobs its listing no longer includes. */
  wouldClose: number;
  /** Jobs actually closed (0 in shadow mode or while held). */
  closed: number;
  /** A mass close held until a second fetch agrees. */
  held: boolean;
  error?: string;
}

export interface IngestSourceResult {
  sourceId: string;
  name: string;
  fetched: number;
  inserted: number;
  error?: string;
  /** HTTP status of a failed board fetch, when the board answered. */
  status?: number;
  close?: BoardClose;
  /** The board no longer exists; `close` reports its jobs closing. */
  gone?: boolean;
  /** The source's type, which is also its platform pool. */
  type?: string;
  /** Time spent fetching the board, including any wait for its rate slot. */
  fetchMs?: number;
  /** Time spent writing its postings and run status, including any wait for a write lane. */
  writeMs?: number;
  /** The writes hit the database's statement timeout once and succeeded on a retry. */
  writeRetried?: boolean;
}

// ---------------------------------------------------------------- failures

/**
 * What a failed fetch says about the board. `not_found` (404, 410) and
 * `refused` (403, or a response that isn't a board) are definite answers;
 * everything else (timeouts, 5xx, 429, our own database errors) is
 * `transient` and never counts toward a board being gone. All three ATSes
 * answer a clean 404 for a board that doesn't exist (checked 2026-09-24).
 */
export type FailureKind = 'not_found' | 'refused' | 'transient';

export function classifyFailure(err: unknown): FailureKind {
  if (err instanceof FetchError) {
    if (err.status === 404 || err.status === 410) return 'not_found';
    if (err.status === 403) return 'refused';
    return 'transient';
  }
  if (err instanceof UnreadableBoardError) return 'refused';
  return 'transient';
}

/** A board is gone after this many 404 runs in a row... */
export const GONE_NOT_FOUND_RUNS = 3;
/** ...spanning at least this many days. */
export const GONE_NOT_FOUND_DAYS = 5;
/** Or after this many days of 403s or unreadable responses. */
export const GONE_REFUSED_DAYS = 14;

/**
 * Whether this failure confirms the board is gone. The streak counts every
 * failure since the last success; the current one has to be definite, and the
 * streak has to have lasted long enough that a board having a bad week isn't
 * mistaken for a dead one.
 */
export function isGone(kind: FailureKind, streak: number, firstErrorAt: string, now: number): boolean {
  const days = (now - Date.parse(firstErrorAt)) / 86_400_000;
  if (kind === 'not_found') return streak >= GONE_NOT_FOUND_RUNS && days >= GONE_NOT_FOUND_DAYS;
  if (kind === 'refused') return days >= GONE_REFUSED_DAYS;
  return false;
}

/** Days a board waits after a failure, by streak: retried next run, then 2, 4, 7. */
export function backoffDays(streak: number): number {
  if (streak <= 1) return 0;
  if (streak === 2) return 2;
  if (streak === 3) return 4;
  return 7;
}

/** How long a gone board waits before it's checked again. */
export const GONE_RECHECK_DAYS = 7;

const daysLater = (from: number, days: number) => new Date(from + days * 86_400_000).toISOString();

/** Source types whose jobs close by board (their adapters return whole boards). */
export function wholeBoardTypes(): JobSourceType[] {
  return Object.values(ADAPTERS)
    .filter((a) => a.listsWholeBoard)
    .map((a) => a.type);
}

/**
 * Postings a source inserts per run, newest first; the rest of a bigger board
 * is only kept open (`touch_jobs`), never added. Raised from 50 to 500 on
 * 2026-09-24: at 50, 762 boards were cut short and about 69k listed roles
 * never reached the index. At 500 only 32 boards are cut (the largest lists
 * about 5,000) and the index can hold about 172k of the 196k roles boards list,
 * roughly 300 MB more at ~4.4 KB a row, which the Supabase Pro plan absorbs.
 */
export const DEFAULT_LIMIT_PER_SOURCE = 500;

/**
 * Default staleness window for closing jobs, in days. Set to roughly 2x the
 * ingest cadence (the app currently ingests daily), per INGESTION-BUILD-SPEC §2b.
 */
export const DEFAULT_STALE_DAYS = 5;

type JobSourceRow = Database['public']['Tables']['job_sources']['Row'];

/**
 * Runs ingestion for every active job source belonging to `userId`: fetches
 * via each source's adapter, dedupes within the batch, and upserts into the
 * global `jobs` table (conflicts on fingerprint are ignored — the row that
 * won first-seen stays). One bad source never aborts the others. Scoring is
 * intentionally out of scope here; that's owned by src/lib/matching.
 */
export async function runIngestionForUser(
  supabase: SupabaseClient<Database>,
  userId: string,
  opts?: { limitPerSource?: number },
): Promise<IngestSourceResult[]> {
  const limitPerSource = opts?.limitPerSource ?? DEFAULT_LIMIT_PER_SOURCE;

  const sources: JobSourceRow[] = [];
  let from = 0;
  for (;;) {
    const { data, error } = await supabase
      .from('job_sources')
      .select('*')
      .eq('user_id', userId)
      .eq('active', true)
      .range(from, from + POSTGREST_PAGE_SIZE - 1);
    if (error) {
      throw new Error(
        `runIngestionForUser: failed to load job_sources for user ${userId}: ${error.message}`,
      );
    }
    sources.push(...(data ?? []));
    if (!data || data.length < POSTGREST_PAGE_SIZE) break;
    from += POSTGREST_PAGE_SIZE;
  }

  const results: IngestSourceResult[] = [];
  for (const source of sources) {
    results.push(await runOneSource(supabase, source, limitPerSource));
  }
  return results;
}

export interface GlobalIngestRun {
  results: IngestSourceResult[];
  /** Boards left for the next run because the time budget ran out. */
  notReached: number;
  /** Boards skipped because they're backing off after failures (next_due_at). */
  deferred: number;
  /** Per-platform request counts and rates, when the run used pools. */
  platforms?: PlatformStats[];
  /** Average wait for a database write lane, when the run used pools. */
  avgLaneWaitMs?: number;
}

/** How fast one platform's boards are fetched, and by how many workers. */
export interface PlatformRate {
  /** Requests a second the platform is asked. */
  perSecond: number;
  /** Boards in flight at once. Enough to keep the rate busy while boards write. */
  workers: number;
}

/**
 * Starting rates (docs/INGEST-PLAN.md, PR 4, decided 2026-09-25). They rise
 * toward 4, 3 and 1 a second only after a week with no 429s, through the
 * INGEST_RATES variable rather than a code change.
 */
export const DEFAULT_PLATFORM_RATES: Record<string, PlatformRate> = {
  greenhouse: { perSecond: 2, workers: 6 },
  ashby: { perSecond: 1.5, workers: 5 },
  lever: { perSecond: 0.5, workers: 2 },
};

/** A global source of any other type is fetched gently. */
export const FALLBACK_PLATFORM_RATE: PlatformRate = { perSecond: 0.5, workers: 1 };

/** Boards writing to the database at once, across every platform. */
export const DEFAULT_WRITE_LANES = 3;

export interface PlatformStats {
  type: string;
  boards: number;
  requests: number;
  throttled: number;
  /** The rate at the end of the run: halved once per 429. */
  perSecond: number;
  /** Stopped early after repeated 429s. */
  tripped: boolean;
  /** Average wait for a request slot: time the rate, not the board, cost. */
  avgSlotWaitMs: number;
}

/**
 * Parses INGEST_RATES, e.g. `greenhouse=4,ashby=3,lever=1`, over the defaults.
 * Workers scale with a raised rate so the pool can keep up. Anything
 * unreadable is ignored with the reason, so a typo can't stop the ingest.
 */
export function parsePlatformRates(
  value: string | undefined,
  defaults: Record<string, PlatformRate> = DEFAULT_PLATFORM_RATES,
): { rates: Record<string, PlatformRate>; ignored: string[] } {
  const rates: Record<string, PlatformRate> = { ...defaults };
  const ignored: string[] = [];
  for (const part of (value ?? '').split(',').map((p) => p.trim()).filter(Boolean)) {
    const [type, raw] = part.split('=').map((p) => p.trim());
    const perSecond = Number(raw);
    if (!type || !isJobSourceType(type) || !(perSecond > 0) || perSecond > 20) {
      ignored.push(part);
      continue;
    }
    const base = defaults[type] ?? FALLBACK_PLATFORM_RATE;
    const workers = Math.max(base.workers, Math.ceil((base.workers * perSecond) / base.perSecond));
    rates[type] = { perSecond, workers };
  }
  return { rates, ignored };
}

/**
 * Runs ingestion for every active *global* (system-owned, null user_id) source.
 * WORKER-SPEC §4a — company boards discovered by the worker are promoted to
 * global sources and fetched here, once, rather than per user. Same adapter
 * path as runIngestionForUser; only the source-selection filter differs.
 *
 * Oldest first, within a time budget (docs/INGEST-PLAN.md, PR 0). A run can't
 * reach every board before GitHub's time limit, and the list used to come
 * back in no particular order, so some boards were never fetched and others
 * fell far enough behind for the 5-day rule to close their live jobs. Now the
 * boards fetched longest ago (never-fetched first) go first, and once
 * `deadline` passes no new board starts, so each run picks up where the last
 * stopped. Every board commits its own writes as it finishes.
 */
export async function runIngestionForGlobalSources(
  supabase: SupabaseClient<Database>,
  opts?: {
    limitPerSource?: number;
    deadline?: number;
    now?: () => number;
    closeMode?: CloseMode;
    /**
     * Fetch several boards at once, one pool per platform (PR 4). Without it
     * boards run one at a time, as the Vercel path and older callers expect.
     */
    platforms?: Record<string, PlatformRate>;
    writeLanes?: number;
    /** Paces the rate gates; tests pass a fake one. */
    clock?: Clock;
    fetch?: typeof fetch;
    /**
     * Boards to fetch before every other, in their oldest-first order: people's
     * dream companies (src/lib/ingestion/dream.ts). Each run reaches about a
     * quarter of all boards, so without this a board waits about two days.
     */
    first?: ReadonlySet<string>;
  },
): Promise<GlobalIngestRun> {
  const limitPerSource = opts?.limitPerSource ?? DEFAULT_LIMIT_PER_SOURCE;
  const now = opts?.now ?? Date.now;

  // All sources are loaded before any is processed, so the runner's own
  // last_run_at writes can't shift the pages under it.
  const sources: JobSourceRow[] = [];
  let from = 0;
  for (;;) {
    const { data, error } = await supabase
      .from('job_sources')
      .select('*')
      .is('user_id', null)
      .eq('active', true)
      .order('last_run_at', { ascending: true, nullsFirst: true })
      .order('id', { ascending: true })
      .range(from, from + POSTGREST_PAGE_SIZE - 1);
    if (error) {
      throw new Error(`runIngestionForGlobalSources: failed to load sources: ${error.message}`);
    }
    sources.push(...(data ?? []));
    if (!data || data.length < POSTGREST_PAGE_SIZE) break;
    from += POSTGREST_PAGE_SIZE;
  }

  // Failing boards back off (next_due_at); everything else is due.
  const startedAt = now();
  const due = prioritize(
    sources.filter((s) => !s.next_due_at || Date.parse(s.next_due_at) <= startedAt),
    opts?.first,
  );

  const closeMode = opts?.closeMode ?? 'off';
  const pastDeadline = () => opts?.deadline !== undefined && now() >= opts.deadline;

  if (!opts?.platforms) {
    const results: IngestSourceResult[] = [];
    for (const source of due) {
      if (pastDeadline()) break;
      results.push(await runOneSource(supabase, source, limitPerSource, { closeMode }));
    }
    return { results, notReached: due.length - results.length, deferred: sources.length - due.length };
  }

  // One pool per platform, all at once. Each keeps the oldest-first order
  // within its platform, is paced by its own rate gate, and stops starting
  // boards at the deadline or when its gate trips. Writes share a few lanes
  // across every pool, so the database sees at most that many boards at once.
  const clock = opts.clock ?? realClock;
  const lanes = new Semaphore(opts.writeLanes ?? DEFAULT_WRITE_LANES, clock);
  const writeLane = <T>(fn: () => Promise<T>) => lanes.run(fn);
  const byType = new Map<string, JobSourceRow[]>();
  for (const source of due) {
    const list = byType.get(source.type) ?? [];
    list.push(source);
    byType.set(source.type, list);
  }

  const pools = [...byType].map(async ([type, boards]) => {
    const rate = opts.platforms?.[type] ?? FALLBACK_PLATFORM_RATE;
    const gate = new RateGate(rate.perSecond, { clock });
    const boardFetch = gatedFetch(gate, opts.fetch ?? fetch, { clock });
    const results = await runPool(
      boards,
      rate.workers,
      (source) => runOneSource(supabase, source, limitPerSource, { closeMode, fetch: boardFetch, writeLane }),
      () => pastDeadline() || gate.tripped,
    );
    const stats: PlatformStats = {
      type,
      boards: results.length,
      requests: gate.requests,
      throttled: gate.throttled,
      perSecond: gate.perSecond,
      tripped: gate.tripped,
      avgSlotWaitMs: gate.requests ? Math.round(gate.waitedMs / gate.requests) : 0,
    };
    return { results, stats };
  });

  const done = await Promise.all(pools);
  const results = done.flatMap((d) => d.results);
  return {
    results,
    notReached: due.length - results.length,
    deferred: sources.length - due.length,
    platforms: done.map((d) => d.stats),
    avgLaneWaitMs: results.length ? Math.round(lanes.waitedMs / results.length) : 0,
  };
}

/**
 * The listed boards first, then the rest, each group keeping its order
 * (oldest fetched first). The platform pools split this list by type and keep
 * its order, so the listed boards lead in every pool too.
 */
export function prioritize<T extends { id: string }>(boards: readonly T[], first?: ReadonlySet<string>): T[] {
  if (!first || first.size === 0) return [...boards];
  return [...boards.filter((b) => first.has(b.id)), ...boards.filter((b) => !first.has(b.id))];
}

// PostgREST caps a response at 1000 rows regardless of table size — an
// unpaginated select silently truncates rather than erroring. Verified live:
// with 1708 active global sources, a single ingest run touched exactly 1000
// of them (in 3 minutes — well under the 30-minute timeout, so this was never
// a time problem) and 708 sources had literally never been ingested, ever.
// Same bug, same fix as existingSlugs() in worker/registry/candidates.ts.
const POSTGREST_PAGE_SIZE = 1000;

/**
 * The 5-day rule for jobs no board can vouch for (docs/INGEST-PLAN.md): open
 * jobs not seen for `staleDays` whose owner isn't an active global whole-board
 * source (aggregators, user-added sources, Workday, captures, jobs with no
 * company). Whole-board jobs close by listing instead (`runOneSource`). Batched
 * in the database like `reconcileOpenJobs`; a deadline stops it between
 * batches. Returns the count closed.
 */
export async function reconcileUnownedJobs(
  supabase: SupabaseClient<Database>,
  staleDays: number = DEFAULT_STALE_DAYS,
  opts?: { deadline?: number; now?: () => number },
): Promise<number> {
  const now = opts?.now ?? Date.now;
  const types = wholeBoardTypes();
  let closed = 0;
  for (let i = 0; i < 2_000; i++) {
    if (opts?.deadline !== undefined && now() >= opts.deadline) break;
    const { data, error } = await supabase.rpc('reconcile_unowned_jobs_batch', {
      p_stale_days: staleDays,
      p_batch: RECONCILE_BATCH,
      p_whole_board_types: types,
    });
    if (error) throw new Error(`reconcile (unowned) batch failed: ${error.message}`);
    const n = typeof data === 'number' ? data : 0;
    closed += n;
    if (n < RECONCILE_BATCH) break;
  }
  return closed;
}

/**
 * The old rule, kept for shadow mode and removed in PR 6 of the ingest plan:
 * closes jobs no source has produced within the staleness window (§2b). Global,
 * not per-user — the `jobs` table is shared — so call this once per ingest
 * cycle, after the fetch, not inside a per-user loop. Returns the count closed.
 * Service-role only (the RPC is locked down).
 */
export async function reconcileOpenJobs(
  supabase: SupabaseClient<Database>,
  staleDays: number = DEFAULT_STALE_DAYS,
  opts?: { deadline?: number; now?: () => number },
): Promise<number> {
  let closed = 0;
  const now = opts?.now ?? Date.now;

  // Each call closes up to RECONCILE_BATCH rows entirely inside the database:
  // the ids never reach the request URL (a client-side .in() of 2000 UUIDs got
  // a 400 for an over-long URL), and the statement is bounded so it cannot
  // reach the timeout. Loop until a call closes a short page, meaning the
  // stale set is drained. A hard cap on iterations guards against a bug making
  // this never converge — at 500 a batch, it covers a million stale jobs.
  // A deadline stops it between batches; whatever is left closes next run.
  for (let i = 0; i < 2_000; i++) {
    if (opts?.deadline !== undefined && now() >= opts.deadline) break;
    const { data, error } = await supabase.rpc('reconcile_open_jobs_batch', {
      p_stale_days: staleDays,
      p_batch: RECONCILE_BATCH,
    });
    if (error) throw new Error(`reconcile batch failed: ${error.message}`);

    const n = typeof data === 'number' ? data : 0;
    closed += n;
    if (n < RECONCILE_BATCH) break;
  }

  return closed;
}

/** Narrows the DB's `Json` config column to the string map adapters expect. */
function toConfigRecord(config: Json): Record<string, string> {
  if (!config || typeof config !== 'object' || Array.isArray(config)) return {};
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(config)) {
    if (typeof value === 'string') result[key] = value;
  }
  return result;
}

/**
 * Fetches one board, writes its postings, and (for global whole-board sources,
 * when `closeMode` isn't off) closes the jobs its listing no longer includes.
 * The close runs only after the fetch and every write for the board
 * succeeded: a board that failed anywhere closes nothing.
 */
export async function runOneSource(
  supabase: SupabaseClient<Database>,
  source: JobSourceRow,
  limitPerSource: number,
  opts?: {
    closeMode?: CloseMode;
    /** The fetch the adapter uses; the global pools pass a rate-gated one. */
    fetch?: typeof fetch;
    /** Runs the board's database writes; the global pools cap how many at once. */
    writeLane?: <T>(fn: () => Promise<T>) => Promise<T>;
  },
): Promise<IngestSourceResult> {
  const runAt = new Date().toISOString();
  const closeMode = opts?.closeMode ?? 'off';
  const writeLane = opts?.writeLane ?? (<T>(fn: () => Promise<T>) => fn());
  const started = Date.now();
  let fetchMs: number | undefined;
  let adapter: JobSourceAdapter | null = null;

  try {
    // The enum also carries job origins that aren't feeds ('extension'); a
    // check constraint keeps those out of job_sources, and this narrows the
    // type to match. Hitting it is recorded as the source's run error.
    if (!isJobSourceType(source.type)) {
      throw new Error(`"${source.type}" is a job origin, not a runnable source type`);
    }
    adapter = getAdapter(source.type);
    const config = toConfigRecord(source.config);

    const ingested = await adapter.fetchJobs(config, {
      limit: limitPerSource,
      since: source.last_run_at ?? undefined,
      fetch: opts?.fetch ?? fetch,
    });
    fetchMs = Date.now() - started;
    const wholeBoard = adapter.listsWholeBoard;

    const fetched = ingested.length;
    const { insert, touch } = splitForCap(ingested, limitPerSource);
    let writeRetried = false;
    const markRetried = () => {
      writeRetried = true;
    };
    const writeBoard = async () => {
      const companyId = await companyIdForSource(supabase, source.id);
      const { inserted, refreshed } = await retryOnTimeout(markRetried, async () => ({
        inserted: await upsertJobs(supabase, insert, companyId),
        refreshed: await touchJobs(supabase, touch, companyId),
      }));
      if (companyId && inserted > 0) await fillDisplayName(supabase, companyId, insert);

      // Every write succeeded, so the listing is trustworthy: close what it no
      // longer includes. A close failure is reported but doesn't fail the board;
      // its postings were written, and the next run tries the close again.
      const close =
        closeMode !== 'off' && source.user_id === null && wholeBoard
          ? await closeUnlisted(supabase, source.id, listedFingerprints(ingested), closeMode)
          : undefined;

      await recordRun(supabase, source.id, {
        last_run_at: runAt,
        last_run_status: 'ok',
        last_run_message:
          `Fetched ${fetched}, inserted ${inserted} new.` +
          (touch.length ? ` ${refreshed} of ${touch.length} past the cap kept open.` : '') +
          (close ? ` ${closeSummary(close)}` : ''),
        last_run_job_count: inserted,
        last_success_at: runAt,
        last_listed_count: fetched,
        fail_streak: 0,
        first_error_at: null,
        next_due_at: null,
      });
      return { inserted, close };
    };
    const { inserted, close } = await writeLane(writeBoard);

    return {
      sourceId: source.id,
      name: source.name,
      type: source.type,
      fetched,
      inserted,
      fetchMs,
      writeMs: Date.now() - started - fetchMs,
      ...(writeRetried ? { writeRetried } : {}),
      ...(close ? { close } : {}),
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const status = err instanceof FetchError ? err.status : undefined;
    const streak = (source.fail_streak ?? 0) + 1;
    const firstErrorAt = source.first_error_at ?? runAt;
    const runMs = Date.parse(runAt);
    const gone = isGone(classifyFailure(err), streak, firstErrorAt, runMs);

    // A board confirmed gone has its jobs closed (reported only, in shadow).
    const close = await writeLane(async () => {
      const close =
        gone && closeMode !== 'off' && source.user_id === null && adapter?.listsWholeBoard
          ? await closeGone(supabase, source.id, closeMode)
          : undefined;

      await recordRun(supabase, source.id, {
        last_run_at: runAt,
        last_run_status: 'error',
        last_run_message: gone
          ? `${message} Board gone: failing since ${firstErrorAt.slice(0, 10)} (${streak} runs).` +
            (close ? ` ${goneSummary(close)}` : '')
          : message,
        last_run_job_count: 0,
        fail_streak: streak,
        first_error_at: firstErrorAt,
        next_due_at: gone
          ? daysLater(runMs, GONE_RECHECK_DAYS)
          : backoffDays(streak) > 0
            ? daysLater(runMs, backoffDays(streak))
            : null,
      });
      return close;
    });

    return {
      sourceId: source.id,
      name: source.name,
      type: source.type,
      ...(fetchMs !== undefined ? { fetchMs } : {}),
      fetched: 0,
      inserted: 0,
      error: message,
      ...(status !== undefined ? { status } : {}),
      ...(gone ? { gone: true } : {}),
      ...(close ? { close } : {}),
    };
  }
}

/**
 * A statement cut off by the database's 8-second limit. Writes on the jobs
 * table occasionally stall for seconds while Postgres folds pending entries
 * into the title search index, and with several boards writing at once one of
 * them can land on the stall (docs/INGEST-PLAN.md, PR 4).
 */
export function isStatementTimeout(err: unknown): boolean {
  return err instanceof Error && /statement timeout/i.test(err.message);
}

/**
 * Runs a board's posting writes, and once more if they hit the statement
 * timeout. Safe to repeat: the timed-out statement rolled back, and upserting
 * or touching the same postings again ends in the same state (a retry can only
 * undercount "inserted", since rows from a batch that did commit now exist).
 * Never wrap the close in this: a second close call in one run would count as
 * the second fetch that confirms a held mass close.
 */
export async function retryOnTimeout<T>(onRetry: () => void, fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if (!isStatementTimeout(err)) throw err;
    onRetry();
    return fn();
  }
}

/** Closes (or, in shadow mode, counts) every open job of a board that's gone. */
async function closeGone(
  supabase: SupabaseClient<Database>,
  sourceId: string,
  mode: 'shadow' | 'on',
): Promise<BoardClose> {
  const result: BoardClose = { mode, openOwned: 0, wouldClose: 0, closed: 0, held: false };
  for (let call = 0; call < MAX_CLOSE_CALLS; call++) {
    const { data, error } = await supabase.rpc('close_board_gone', {
      p_source_id: sourceId,
      p_dry_run: mode === 'shadow',
    });
    const row = data?.[0];
    if (error || !row) {
      const message = error?.message ?? 'no result';
      console.error(`[ingest] closing a gone board's jobs (source ${sourceId}) failed: ${message}`);
      return { ...result, error: message };
    }
    if (call === 0) {
      result.openOwned = row.open_owned;
      result.wouldClose = row.open_owned;
    }
    result.closed += row.closed;
    if (mode === 'shadow' || row.remaining <= 0 || row.closed === 0) break;
  }
  return result;
}

function goneSummary(close: BoardClose): string {
  if (close.error) return `Closing its jobs failed: ${close.error}`;
  if (close.mode === 'shadow') return `Would close its ${close.wouldClose} open jobs (shadow).`;
  return `Closed its ${close.closed} open jobs.`;
}

// ---------------------------------------------------------------- health

export interface CoverageHealth {
  /** Active global boards. */
  active: number;
  /** Healthy boards (not failing) with no successful fetch in the window: the run isn't reaching them. */
  unverified: number;
  /** Boards whose last fetch failed. */
  failing: number;
}

/** Hours without a successful fetch before a healthy board counts as unverified. */
export const UNVERIFIED_HOURS = 72;

/**
 * How well the ingest is keeping up, for the red-run alarm: a board the run
 * keeps missing is the failure that let the old 5-day rule close live jobs.
 * Failing boards are counted apart; they have their own backoff.
 */
export async function coverageHealth(supabase: SupabaseClient<Database>, now: number = Date.now()): Promise<CoverageHealth> {
  const cutoff = new Date(now - UNVERIFIED_HOURS * 3_600_000).toISOString();
  const count = async (label: string, build: (q: ReturnType<typeof base>) => ReturnType<typeof base>) => {
    const { count: n, error } = await build(base());
    if (error) throw new Error(`coverage check (${label}) failed: ${error.message}`);
    return n ?? 0;
  };
  const base = () => supabase.from('job_sources').select('id', { count: 'exact', head: true }).is('user_id', null).eq('active', true);
  return {
    active: await count('active', (q) => q),
    unverified: await count('unverified', (q) => q.eq('fail_streak', 0).or(`last_success_at.is.null,last_success_at.lt.${cutoff}`)),
    failing: await count('failing', (q) => q.gt('fail_streak', 0)),
  };
}

/** Writes a board's run record; a failure is logged, never thrown. */
async function recordRun(
  supabase: SupabaseClient<Database>,
  sourceId: string,
  update: Database['public']['Tables']['job_sources']['Update'],
): Promise<void> {
  const { error } = await supabase.from('job_sources').update(update).eq('id', sourceId);
  if (error) console.error(`[ingest] recording the run for source ${sourceId} failed: ${error.message}`);
}

/** Every posting the board listed, by fingerprint (inserted or only refreshed). */
export function listedFingerprints(jobs: IngestedJob[]): string[] {
  return [...new Set(jobs.filter((j) => j.title?.trim() && j.company?.trim()).map(fingerprint))];
}

/** Calls per board, at up to 500 closed each: a 25,000-job board is the ceiling. */
const MAX_CLOSE_CALLS = 50;

/**
 * Closes (or, in shadow mode, counts) a board's open jobs that its listing
 * no longer includes, through `close_board_unlisted`, which holds a mass
 * close until a second fetch agrees and closes at most 500 rows a call.
 */
async function closeUnlisted(
  supabase: SupabaseClient<Database>,
  sourceId: string,
  listed: string[],
  mode: 'shadow' | 'on',
): Promise<BoardClose> {
  const result: BoardClose = { mode, openOwned: 0, wouldClose: 0, closed: 0, held: false };
  for (let call = 0; call < MAX_CLOSE_CALLS; call++) {
    const { data, error } = await supabase.rpc('close_board_unlisted', {
      p_source_id: sourceId,
      p_fingerprints: listed,
      p_dry_run: mode === 'shadow',
    });
    const row = data?.[0];
    if (error || !row) {
      const message = error?.message ?? 'no result';
      console.error(`[ingest] closing unlisted jobs for source ${sourceId} failed: ${message}`);
      return { ...result, error: message };
    }
    if (call === 0) {
      result.openOwned = row.open_owned;
      result.wouldClose = row.would_close;
    }
    result.closed += row.closed;
    result.held = row.held;
    if (mode === 'shadow' || row.held || row.remaining <= 0 || row.closed === 0) break;
  }
  return result;
}

function closeSummary(close: BoardClose): string {
  if (close.error) return `Closing failed: ${close.error}`;
  if (close.held) return `Held a close of ${close.wouldClose} of ${close.openOwned} open jobs until a second fetch agrees.`;
  if (close.mode === 'shadow') return `Would close ${close.wouldClose} no longer listed (shadow).`;
  return `Closed ${close.closed} no longer listed.`;
}

/**
 * The company a source belongs to, or null.
 *
 * `companies.job_source_id` is set by the discovery pipeline when it promotes
 * a company to a source, so this is one indexed lookup per source per run —
 * not per job. Aggregator sources (remotive, remoteok) have no company row and
 * return null, which is correct: those postings really do come from many
 * employers through one feed.
 */
/**
 * The company's display name (docs/DREAM-COMPANIES-PLAN.md), the first time
 * its board yields jobs: the name its postings use most ("ConsumerEdge"),
 * since `companies.name` is often the board slug. Only fills a missing name,
 * so it costs a write once per company. A failure is logged and skipped: the
 * name is for search and display, and the next new posting tries again.
 */
async function fillDisplayName(
  supabase: SupabaseClient<Database>,
  companyId: string,
  jobs: readonly IngestedJob[],
): Promise<void> {
  const name = mostCommonCompany(jobs);
  if (!name) return;
  const { error } = await supabase
    .from('companies')
    .update({ display_name: name })
    .eq('id', companyId)
    .is('display_name', null);
  if (error) console.error(`[ingest] display name for company ${companyId} not saved: ${error.message}`);
}

/** The company name most of these postings give; ties go to the first seen. */
export function mostCommonCompany(jobs: readonly Pick<IngestedJob, 'company'>[]): string | null {
  const counts = new Map<string, number>();
  for (const job of jobs) {
    const name = job.company.trim();
    if (name) counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  let best: string | null = null;
  for (const [name, n] of counts) if (best === null || n > (counts.get(best) ?? 0)) best = name;
  return best;
}

async function companyIdForSource(
  supabase: SupabaseClient<Database>,
  sourceId: string,
): Promise<string | null> {
  const { data, error } = await supabase
    .from('companies')
    .select('id')
    .eq('job_source_id', sourceId)
    .maybeSingle();

  if (error) {
    // Not fatal: the job is still worth ingesting unlinked, and the next run
    // heals it through the RPC's coalesce.
    console.error(`[ingest] company lookup failed for source ${sourceId}: ${error.message}`);
    return null;
  }
  return data?.id ?? null;
}

/**
 * Which of a source's postings to insert and which only to mark seen.
 *
 * Whole-board adapters return every posting a board lists (AdapterContext).
 * The newest `limit` go through `ingest_jobs` (inserted if new, refreshed if
 * not); the rest are only refreshed (`touch_jobs`), so a job already in the
 * index stays open while its board lists it, and the cap still bounds growth.
 * Newest first so that on a big board new postings make the cut rather than
 * whichever the API happens to list first. Undated postings sort last.
 */
export function splitForCap(jobs: IngestedJob[], limit: number): { insert: IngestedJob[]; touch: IngestedJob[] } {
  if (jobs.length <= limit) return { insert: jobs, touch: [] };
  const time = (j: IngestedJob) => {
    const t = j.posted_at ? Date.parse(j.posted_at) : Number.NaN;
    return Number.isNaN(t) ? -Infinity : t;
  };
  const sorted = [...jobs].sort((a, b) => time(b) - time(a));
  return { insert: sorted.slice(0, limit), touch: sorted.slice(limit) };
}

/** Fingerprints per `touch_jobs` call, well inside the statement timeout. */
const TOUCH_BATCH = 500;

/**
 * Marks postings past the insert cap as seen, keeping any we already have
 * open, and makes this board their owner (the last board to list a job owns
 * it; docs/INGEST-PLAN.md). Inserts nothing. Returns how many rows it
 * refreshed.
 */
async function touchJobs(
  supabase: SupabaseClient<Database>,
  jobs: IngestedJob[],
  companyId: string | null,
): Promise<number> {
  const fingerprints = [...new Set(jobs.filter((j) => j.title?.trim() && j.company?.trim()).map(fingerprint))].sort();
  let touched = 0;
  for (let i = 0; i < fingerprints.length; i += TOUCH_BATCH) {
    const { data, error } = await supabase.rpc('touch_jobs', {
      p_fingerprints: fingerprints.slice(i, i + TOUCH_BATCH),
      p_company_id: companyId,
    });
    if (error) throw new Error(`touch_jobs failed: ${error.message}`);
    touched += typeof data === 'number' ? data : 0;
  }
  return touched;
}

/** Payload row for the `ingest_jobs` RPC — the job fields plus its fingerprint. */
export type IngestJobRow = Omit<
  Database['public']['Tables']['jobs']['Insert'],
  'id' | 'first_seen_at' | 'last_seen_at' | 'is_open'
>;

/**
 * The stored row for one posting: its text made storable, and every column
 * derived from it (deal-breaker flags, the deterministic facts). Ingestion
 * writes these through `ingest_jobs`; editing a saved job (lib/ext/edit-job.ts)
 * writes the same row in place, so an edited job reads like an ingested one.
 */
export function jobRowFor(job: IngestedJob, companyId: string | null, fp: string = fingerprint(job)): IngestJobRow {
  // One posting with a character Postgres or JSON can't carry fails the whole
  // batch, so text is cleaned here, after fingerprinting (a hash, unaffected).
  const text = (v: string | null) => (v === null ? null : storableText(v));
  return {
    fingerprint: fp,
    source_type: job.source_type,
    source_name: text(job.source_name),
    external_id: text(job.external_id),
    title: storableText(job.title),
    company: storableText(job.company),
    // Resolved from the job_source this fetch ran against, not parsed out of
    // `source_name`. For ATS boards the source IS the company, so this is a
    // real key rather than a name match — matching on the company text only
    // resolved 55% and would have been a guess besides.
    company_id: companyId,
    location: text(job.location),
    remote_mode: job.remote_mode,
    salary_min: job.salary_min,
    salary_max: job.salary_max,
    salary_currency: job.salary_currency,
    salary_period: job.salary_period ?? 'year',
    description: text(job.description),
    url: storableText(job.url),
    posted_at: job.posted_at,
    // Computed here rather than in SQL so the stored flags and the scorer share
    // one definition of each pattern (see dealbreakerFlags). Onboarding counts
    // deal-breakers table-wide, which needs them on the row.
    dealbreaker_flags: dealbreakerFlags(job),
    // Deterministic facts, computed from the posting's own text at ingestion so
    // search can filter on them without reading descriptions at query time.
    ...(() => {
      const f = extractJobFacts(job);
      return {
        education_level: f.educationLevel,
        education_equivalent_ok: f.educationEquivalentOk,
        years_experience_min: f.yearsExperienceMin,
        seniority_level: f.seniorityLevel,
        sponsorship: f.sponsorship,
        travel_required: f.travelRequired,
        employment_type: f.employmentType,
      };
    })(),
  };
}

/**
 * Dedupes a single source's batch by fingerprint (a source can return the same
 * role twice — cross-posted categories, pagination overlap) then persists via
 * the `ingest_jobs` RPC. That RPC inserts new jobs and, on an existing
 * fingerprint, refreshes only `last_seen_at` / `is_open` (staleness tracking,
 * §2) without overwriting first-seen content. Returns the count of new rows.
 * Also the extension capture route's way in (src/lib/ext/save-capture.ts), so a
 * captured job is fingerprinted and fact-extracted exactly like an ingested one.
 */
export async function upsertJobs(
  supabase: SupabaseClient<Database>,
  ingested: IngestedJob[],
  companyId: string | null,
): Promise<number> {
  const byFingerprint = new Map<string, IngestedJob>();
  for (const job of ingested) {
    if (!job.title?.trim() || !job.company?.trim() || !job.url?.trim()) continue;
    const fp = fingerprint(job);
    if (!byFingerprint.has(fp)) {
      byFingerprint.set(fp, job);
    }
  }

  if (byFingerprint.size === 0) return 0;

  // Sorted by fingerprint so boards writing at once lock shared rows in the
  // same order and can't deadlock each other.
  const entries = [...byFingerprint.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const rows: IngestJobRow[] = entries.map(([fp, job]) => jobRowFor(job, companyId, fp));

  // Chunked so one big board is several short statements rather than one long
  // one: 500 rows measured 0.7 s, but the jobs table has been slow when cold
  // (see RECONCILE_BATCH), and PostgREST ends a statement at 8 s.
  let inserted = 0;
  for (let i = 0; i < rows.length; i += INGEST_BATCH) {
    const { data, error } = await supabase.rpc('ingest_jobs', {
      p_jobs: rows.slice(i, i + INGEST_BATCH) as unknown as Json,
    });
    if (error) {
      throw new Error(`ingest_jobs failed: ${error.message}`);
    }
    inserted += typeof data === 'number' ? data : 0;
  }
  return inserted;
}

/** Jobs per `ingest_jobs` call. */
const INGEST_BATCH = 200;

// How many stale jobs each reconcile statement closes. Kept low on purpose:
// jobs carries ~14 indexes, several partial on is_open, so flipping that flag
// rewrites many index entries per row, and on a bloated cold table a 2000-row
// batch measured 7.7s — dangerously near the 8s statement_timeout PostgREST
// enforces. 500 lands around 2s with margin. The backlog clears in more,
// cheaper statements rather than one that risks the ceiling.
const RECONCILE_BATCH = 500;

export function staleCutoff(now: Date, days: number = DEFAULT_STALE_DAYS): string {
  return new Date(now.getTime() - days * 86_400_000).toISOString();
}
