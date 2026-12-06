import { after, NextResponse, type NextRequest } from 'next/server';
import { createServiceClient, hasServiceRole } from '@/lib/supabase/service';
import { bearerMatches, isUserId, runUserCycle } from '@/lib/ingestion/user-cycle';

/**
 * One user's daily cycle, handed out by the Vercel cron (`/api/cron/ingest`).
 *
 * Each user gets their own function and its own 120 seconds. It answers 202 at
 * once so the cron can hand out the next user, then does the work with
 * `after()`, which keeps running for this route's `maxDuration`.
 *
 * 120, up from 60, because the cycle now also reads the top postings and
 * judges their requirements against the resume — up to 50 model calls, most
 * of the time spent waiting on the network. The project is on Vercel Pro,
 * which allows it.
 */

export const dynamic = 'force-dynamic';
export const maxDuration = 120;
const BUDGET_MS = maxDuration * 1000;

export async function POST(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    return NextResponse.json({ error: 'CRON_SECRET is not configured' }, { status: 503 });
  }
  if (!bearerMatches(request.headers.get('authorization'), secret)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (!hasServiceRole()) {
    return NextResponse.json({ error: 'SUPABASE_SERVICE_ROLE_KEY is not set' }, { status: 503 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Expected a JSON body with a userId' }, { status: 400 });
  }
  const userId = (body as { userId?: unknown } | null)?.userId;
  if (!isUserId(userId)) {
    return NextResponse.json({ error: 'userId must be a user id' }, { status: 400 });
  }

  after(async () => {
    const result = await runUserCycle(createServiceClient(), userId, { budgetMs: BUDGET_MS });
    const fetched = result.sources.reduce((n, s) => n + s.fetched, 0);
    const failedSources = result.sources.filter((s) => s.error).length;
    const line =
      `[cron] user ${userId}: ${result.sources.length} own sources, fetched ${fetched}, ` +
      `${failedSources} failed; scored ${result.scored}` +
      (result.reads ? `; read ${result.reads.read} postings, rescored ${result.reads.rescored}` : '') +
      (result.judgments
        ? `; judged ${result.judgments.judged} jobs' requirements, rescored ${result.judgments.rescored}`
        : '');
    if (result.error) console.error(`${line}; failed: ${result.error}`);
    else if (result.reads?.error) console.error(`${line}; reading failed: ${result.reads.error}`);
    else if (result.judgments?.error) console.error(`${line}; judging failed: ${result.judgments.error}`);
    else console.log(line);
  });

  return NextResponse.json({ accepted: userId }, { status: 202 });
}
