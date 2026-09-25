import { timingSafeEqual } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/db';
import { scoreNewJobsForUser } from '@/lib/matching/score';
import { readTopUnreadForUser, type NightlyReadResult } from '@/lib/jobs/read-for-user';
import { judgeTopForUser, type NightlyJudgeResult } from '@/lib/jobs/judge-requirements';
import { runPool } from './pool';
import { runIngestionForUser } from './runner';

/**
 * One user's daily cycle: fetch the sources they added themselves, score new
 * jobs for them, then read the requirements of their top unread jobs and
 * rescore those. The Vercel cron gives each user their own function for this
 * (`/api/cron/ingest/user`), so one slow user can't eat the others' time.
 */

/**
 * How the cycle's time is split. Reading postings may start until half of the
 * budget has gone, judging requirements until four fifths, and the remainder
 * covers the calls still in flight and the rescores that follow. The budget is
 * the calling route's maxDuration: 120 s for the nightly per-user route, 60 s
 * for the "Run ingestion now" button.
 */
const READ_SHARE = 0.5;
const JUDGE_SHARE = 0.8;
const DEFAULT_BUDGET_MS = 60_000;

export interface UserRunResult {
  userId: string;
  sources: Awaited<ReturnType<typeof runIngestionForUser>>;
  scored: number;
  /** The nightly requirements read. Absent when the cycle failed before it. */
  reads?: NightlyReadResult;
  /** The nightly requirement judgments. Absent when the cycle failed before it. */
  judgments?: NightlyJudgeResult;
  error?: string;
}

export async function runUserCycle(
  supabase: SupabaseClient<Database>,
  userId: string,
  opts: { budgetMs?: number } = {},
): Promise<UserRunResult> {
  const started = Date.now();
  const budget = opts.budgetMs ?? DEFAULT_BUDGET_MS;
  try {
    const sources = await runIngestionForUser(supabase, userId);
    // Scoring stays on the deterministic heuristic + learned model, matching
    // `refreshFeed`. Previously this read `isLlmEnabled()`, so simply adding an
    // API key silently switched the daily cron — and every "Run ingestion now"
    // click — onto paid LLM cold-start scoring. The LLM cold-start is a
    // marginal nudge that fades as the learned model takes over; see
    // docs/ROADMAP.md. Flip to `isLlmEnabled()` to A/B it — the per-user daily
    // budget in llmBudget.ts caps the spend either way.
    const scored = await scoreNewJobsForUser(supabase, userId, {
      useLlm: false,
      limit: 100,
    });

    // New jobs were just scored without their requirements, and the best of
    // them sit at the top of the feed looking stronger than they are. Read
    // those postings now and rescore, so the ceiling applies before the user
    // opens the feed rather than while they are looking at it. Its own
    // failures are reported in `reads.error`, never thrown: scoring already
    // succeeded and must still count.
    const reads = await readTopUnreadForUser(supabase, userId, {
      deadline: started + budget * READ_SHARE,
    });

    // With the requirements known, check them against the résumé properly —
    // whether "Program Manager, 2019-2024" meets "program management
    // experience" is a judgment word matching can't make — and rescore.
    const judgments = await judgeTopForUser(supabase, userId, {
      deadline: started + budget * JUDGE_SHARE,
    });
    return { userId, sources, scored, reads, judgments };
  } catch (error) {
    return {
      userId,
      sources: [],
      scored: 0,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

/**
 * Constant-time bearer-token check. A plain `!==` leaks how many leading bytes
 * matched via timing; negligible over the public internet, but this is the only
 * thing standing between an anonymous caller and a full ingestion run.
 */
export function bearerMatches(header: string | null, secret: string): boolean {
  if (!header) return false;
  const expected = Buffer.from(`Bearer ${secret}`);
  const actual = Buffer.from(header);
  // timingSafeEqual throws on length mismatch, which is itself an early exit —
  // compare lengths first so the failure path is uniform.
  if (expected.length !== actual.length) return false;
  return timingSafeEqual(expected, actual);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUserId(value: unknown): value is string {
  return typeof value === 'string' && UUID.test(value);
}

export interface DispatchResult {
  dispatched: number;
  failed: Array<{ userId: string; error: string }>;
}

/**
 * Hands each user to `send`, `concurrency` at a time. `send` only has to get
 * the user accepted (the per-user route answers at once and works after), so
 * hundreds of users fit in the cron's own minute. A failure is collected, not
 * thrown, so one bad hand-off doesn't stop the rest.
 */
export async function dispatchUsers(
  userIds: readonly string[],
  send: (userId: string) => Promise<void>,
  concurrency = 10,
): Promise<DispatchResult> {
  const outcomes = await runPool(userIds, concurrency, async (userId) => {
    try {
      await send(userId);
      return null;
    } catch (err) {
      return { userId, error: err instanceof Error ? err.message : String(err) };
    }
  });
  const failed = outcomes.filter((o): o is { userId: string; error: string } => o !== null);
  return { dispatched: userIds.length - failed.length, failed };
}

/** Users who finished onboarding, every page of them (PostgREST caps a response at 1,000 rows). */
export async function onboardedUserIds(supabase: SupabaseClient<Database>): Promise<string[]> {
  const PAGE = 1000;
  const ids: string[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from('profiles')
      .select('id')
      .not('onboarding_completed_at', 'is', null)
      .order('id', { ascending: true })
      .range(from, from + PAGE - 1);
    if (error) throw new Error(`Couldn't list users: ${error.message}`);
    ids.push(...(data ?? []).map((p) => p.id));
    if (!data || data.length < PAGE) return ids;
  }
}
