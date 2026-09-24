import { after, NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { authenticateExt } from '@/lib/ext/auth';
import { TRACK_STAGES, trackJob } from '@/lib/ext/track';
import { applyDecisionLearning } from '@/lib/matching/learning';

/**
 * POST /api/ext/track: put a saved job on the user's tracker.
 *
 * Body: `{ jobId, stage: 'saved' | 'applied' }`, where jobId came back from
 * /api/ext/capture. Records the same decision the feed's Save / Applied
 * buttons record, then seeds the tracker. See src/lib/ext/track.ts.
 *
 * 200 { ok: true, stage, recorded } · 400 malformed · 401 bad token
 * 404 { ok: false, error: 'not_found' } when the job isn't in the user's feed
 * 500 { ok: false, error: 'server', message }
 */

export const dynamic = 'force-dynamic';

const bodySchema = z.object({
  jobId: z.string().uuid(),
  stage: z.enum(TRACK_STAGES),
});

export async function POST(request: NextRequest) {
  const auth = await authenticateExt(request);
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: 'bad_request', message: 'The request was not valid JSON.' }, { status: 400 });
  }
  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ ok: false, error: 'bad_request', message: 'Choose Saved or Applied.' }, { status: 400 });
  }

  const { jobId, stage } = parsed.data;
  try {
    const result = await trackJob(auth.supabase, auth.userId, jobId, stage);
    if (!result.ok) {
      return NextResponse.json({ ok: false, error: result.error, message: result.message }, { status: 404 });
    }

    if (result.recorded) {
      // Learning rescores the user's whole feed; the popup shouldn't wait on it.
      const { supabase, userId } = auth;
      after(async () => {
        try {
          await applyDecisionLearning(supabase, userId, jobId, result.action);
        } catch (error) {
          console.error(`[ext-track] learning after ${result.action} on ${jobId} failed:`, error);
        }
      });
    }

    return NextResponse.json({ ok: true, stage: result.stage, recorded: result.recorded });
  } catch (error) {
    console.error(`[ext-track] tracking ${jobId} for ${auth.userId} failed:`, error);
    return NextResponse.json(
      { ok: false, error: 'server', message: "Couldn't add this job to your tracker. Try again." },
      { status: 500 },
    );
  }
}
