import { timingSafeEqual } from 'node:crypto';
import { NextResponse, type NextRequest } from 'next/server';
import { createServiceClient, hasServiceRole } from '@/lib/supabase/service';
import { createClient } from '@/lib/supabase/server';
import { pruneExpiredJobs, reconcileUnownedJobs, runIngestionForUser } from '@/lib/ingestion/runner';
import { EVENT_RETENTION_DAYS } from '@/lib/analytics/events';
import { scoreNewJobsForUser } from '@/lib/matching/score';
import { isLlmEnabled } from '@/lib/llm';

/**
 * Ingestion + scoring entrypoint.
 *
 *   GET  — Vercel Cron. Authenticates with `Bearer $CRON_SECRET` and runs for
 *          every user who has finished onboarding.
 *   POST — the "Run ingestion now" button in Settings. Authenticates with the
 *          caller's session and runs for that user only.
 *
 * Both paths use the service-role client because the global `jobs` table is
 * service-role-write-only; the POST path resolves the user from their session
 * first and scopes every operation to that id.
 */

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

interface UserRunResult {
  userId: string;
  sources: Awaited<ReturnType<typeof runIngestionForUser>>;
  scored: number;
  error?: string;
}

async function runForUser(
  supabase: ReturnType<typeof createServiceClient>,
  userId: string,
): Promise<UserRunResult> {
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
    return { userId, sources, scored };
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
function bearerMatches(header: string | null, secret: string): boolean {
  if (!header) return false;
  const expected = Buffer.from(`Bearer ${secret}`);
  const actual = Buffer.from(header);
  // timingSafeEqual throws on length mismatch, which is itself an early exit —
  // compare lengths first so the failure path is uniform.
  if (expected.length !== actual.length) return false;
  return timingSafeEqual(expected, actual);
}

function serviceRoleMissing() {
  return NextResponse.json(
    {
      error:
        'SUPABASE_SERVICE_ROLE_KEY is not set. Ingestion writes to the global jobs ' +
        'table and needs it. Copy it from Supabase > Project Settings > API keys.',
    },
    { status: 503 },
  );
}

/** Vercel Cron — runs every active user. */
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    return NextResponse.json({ error: 'CRON_SECRET is not configured' }, { status: 503 });
  }
  if (!bearerMatches(request.headers.get('authorization'), secret)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (!hasServiceRole()) return serviceRoleMissing();

  const supabase = createServiceClient();
  const { data: profiles, error } = await supabase
    .from('profiles')
    .select('id')
    .not('onboarding_completed_at', 'is', null);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const results: UserRunResult[] = [];
  for (const profile of profiles ?? []) {
    results.push(await runForUser(supabase, profile.id));
  }

  // Close stale jobs once per cycle, after all fetching. Global, so it runs
  // here (the cron) rather than inside the per-user loop (§2b). Only jobs no
  // board can vouch for close on time here (docs/INGEST-PLAN.md): the
  // GitHub ingest closes board jobs by listing, and running the old rule here
  // would close the jobs of boards that run hasn't reached yet.
  let closed = 0;
  let reconcileError: string | undefined;
  try {
    closed = await reconcileUnownedJobs(supabase);
  } catch (err) {
    reconcileError = err instanceof Error ? err.message : String(err);
  }

  // Prune after reconciling, so the run ends smaller than it started. Without
  // this the table only ever grew: reconcile closes a posting but keeps its
  // row and its ~4.8KB description forever, and the accumulation eventually
  // pushed the database past its size quota, which put the whole project into
  // read-only mode and stopped the app writing at all.
  const pruned = await pruneExpiredJobs(supabase);

  // Analytics retention rides the same run. The events table is the other one
  // with no natural ceiling — at ~250 bytes a row and 30-50 events a session,
  // a thousand users is roughly 125MB a month, more headroom than this
  // database has. Ninety days of raw events; roll-ups outlive them.
  let eventsPruned = 0;
  let eventsPruneError: string | null = null;
  const { data: purged, error: purgeError } = await supabase.rpc('delete_expired_events', {
    p_retention_days: EVENT_RETENTION_DAYS,
  });
  if (purgeError) {
    eventsPruneError = purgeError.message;
    console.error(`[ingest] event retention failed: ${purgeError.message}`);
  } else {
    eventsPruned = purged ?? 0;
  }

  return NextResponse.json({
    ok: true,
    users: results.length,
    llm: isLlmEnabled(),
    closed,
    pruned,
    eventsPruned,
    ...(eventsPruneError ? { eventsPruneError } : {}),
    ...(reconcileError ? { reconcileError } : {}),
    results,
  });
}

/** Settings "Run ingestion now" — the signed-in user only. */
export async function POST() {
  const userClient = await createClient();
  const {
    data: { user },
  } = await userClient.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: 'Not signed in' }, { status: 401 });
  }
  if (!hasServiceRole()) return serviceRoleMissing();

  const result = await runForUser(createServiceClient(), user.id);

  return NextResponse.json(
    { ok: !result.error, llm: isLlmEnabled(), ...result },
    { status: result.error ? 500 : 200 },
  );
}
