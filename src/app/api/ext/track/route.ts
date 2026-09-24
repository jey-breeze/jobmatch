import { after, NextResponse } from 'next/server';
import { z } from 'zod';
import { extError, extRoute } from '@/lib/ext/route';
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
 * 429 rate_limited · 500 { ok: false, error: 'server', message }
 * Every response carries X-Weave-Request-Id (src/lib/ext/route.ts).
 */

export const dynamic = 'force-dynamic';

const bodySchema = z.object({
  jobId: z.string().uuid(),
  stage: z.enum(TRACK_STAGES),
});

export const POST = extRoute('track', 'track', async (request, { userId, supabase, log }) => {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return extError(400, 'bad_request', 'The request was not valid JSON.');
  }
  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) {
    return extError(400, 'bad_request', 'Choose Saved or Applied.');
  }

  const { jobId, stage } = parsed.data;
  try {
    const result = await trackJob(supabase, userId, jobId, stage);
    if (!result.ok) return extError(404, result.error, result.message);

    if (result.recorded) {
      // Learning rescores the user's whole feed; the popup shouldn't wait on it.
      after(async () => {
        try {
          await applyDecisionLearning(supabase, userId, jobId, result.action);
        } catch (error) {
          log(`learning after ${result.action} on ${jobId} failed`, error);
        }
      });
    }

    return NextResponse.json({ ok: true, stage: result.stage, recorded: result.recorded });
  } catch (error) {
    log(`tracking ${jobId} failed`, error);
    return extError(500, 'server', "Couldn't add this job to your tracker. Try again.");
  }
});
