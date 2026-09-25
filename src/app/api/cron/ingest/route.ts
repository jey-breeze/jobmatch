import { NextResponse, type NextRequest } from 'next/server';
import { createServiceClient, hasServiceRole } from '@/lib/supabase/service';
import { createClient } from '@/lib/supabase/server';
import { reconcileUnownedJobs } from '@/lib/ingestion/runner';
import {
  bearerMatches,
  dispatchUsers,
  onboardedUserIds,
  runUserCycle,
} from '@/lib/ingestion/user-cycle';
import { EVENT_RETENTION_DAYS } from '@/lib/analytics/events';
import { isLlmEnabled } from '@/lib/llm';

/**
 * Ingestion + scoring entrypoint.
 *
 *   GET  — Vercel Cron. Authenticates with `Bearer $CRON_SECRET` and hands
 *          every user who has finished onboarding to `/api/cron/ingest/user`,
 *          one function each, then runs the global chores (closing stale jobs
 *          no board vouches for, analytics retention).
 *   POST — the "Run ingestion now" button in Settings. Authenticates with the
 *          caller's session and runs for that user only, inline.
 *
 * Both paths use the service-role client because the global `jobs` table is
 * service-role-write-only; the POST path resolves the user from their session
 * first and scopes every operation to that id.
 */

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/** Users handed out at once. Each hand-off only waits for the user to be accepted. */
const DISPATCH_CONCURRENCY = 10;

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
  let userIds: string[];
  try {
    userIds = await onboardedUserIds(supabase);
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }

  // One function per user, so one slow user can't use up everyone's minute.
  // The per-user route answers as soon as it has accepted the user; the
  // origin is this deployment's own public address.
  const userRoute = new URL('/api/cron/ingest/user', request.nextUrl.origin);
  const dispatch = await dispatchUsers(
    userIds,
    async (userId) => {
      const res = await fetch(userRoute, {
        method: 'POST',
        headers: { authorization: `Bearer ${secret}`, 'content-type': 'application/json' },
        body: JSON.stringify({ userId }),
        signal: AbortSignal.timeout(10_000),
      });
      if (res.status !== 202) throw new Error(`per-user route answered ${res.status}`);
    },
    DISPATCH_CONCURRENCY,
  );
  for (const f of dispatch.failed) console.error(`[cron] couldn't hand off user ${f.userId}: ${f.error}`);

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

  // Every hand-off failing means no user was scored today: fail the cron so
  // it shows as an error in Vercel rather than a quiet success.
  const allFailed = userIds.length > 0 && dispatch.dispatched === 0;
  return NextResponse.json(
    {
      ok: !allFailed,
      users: userIds.length,
      dispatched: dispatch.dispatched,
      ...(dispatch.failed.length ? { failed: dispatch.failed } : {}),
      llm: isLlmEnabled(),
      closed,
      eventsPruned,
      ...(eventsPruneError ? { eventsPruneError } : {}),
      ...(reconcileError ? { reconcileError } : {}),
    },
    { status: allFailed ? 500 : 200 },
  );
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

  const result = await runUserCycle(createServiceClient(), user.id);

  return NextResponse.json(
    { ok: !result.error, llm: isLlmEnabled(), ...result },
    { status: result.error ? 500 : 200 },
  );
}
