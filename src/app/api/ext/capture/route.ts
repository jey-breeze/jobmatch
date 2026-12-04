import { NextResponse } from 'next/server';
import { z } from 'zod';
import { extError, extRoute } from '@/lib/ext/route';
import { saveCapture } from '@/lib/ext/save-capture';
import { captureEditsSchema, rawPageSchema } from '@/lib/ingestion/capture';

/**
 * POST /api/ext/capture: save the job on the current page to the user's feed.
 *
 * Body: `{ page: RawPage, edits?: CaptureEdits }`: what extension/src/collect.ts
 * gathered (or a page built from the panel's add-by-hand form), and the
 * person's own title, employer and location, which win over Weavio's reading.
 * The server interprets it (known-ATS API, JSON-LD, or page text), finds or
 * inserts the job, and scores it for this user. See src/lib/ext/save-capture.ts.
 *
 * 200 { ok: true, jobId, score, alreadyExisted, title, company, location,
 *       looksLikeJob, extraction }
 * 400 malformed body · 401 bad token · 413 too large · 429 rate_limited
 * 422 { ok: false, error: 'bad_url' | 'no_title' | 'no_company', message }
 * 500 { ok: false, error: 'server', message }
 * Every response carries X-Weave-Request-Id (src/lib/ext/route.ts).
 */

export const dynamic = 'force-dynamic';
// Up to two guarded LLM calls (page reading, cold-start score) plus an ATS
// lookup; comfortably inside a minute, far outside the default.
export const maxDuration = 60;

/** The payload's own caps (rawPageSchema) total about 2.1 MB. */
const MAX_BODY_BYTES = 2_500_000;

const bodySchema = z.object({ page: rawPageSchema, edits: captureEditsSchema.optional() });

export const POST = extRoute('capture', 'capture', async (request, { userId, supabase, log }) => {
  const length = Number(request.headers.get('content-length') ?? 0);
  if (length > MAX_BODY_BYTES) {
    return extError(413, 'too_large', 'This page is too large to save.');
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return extError(400, 'bad_request', 'The request was not valid JSON.');
  }
  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) {
    return extError(400, 'bad_request', "The extension sent a page Weavio couldn't read. Update the extension.");
  }

  try {
    const saved = await saveCapture(supabase, userId, parsed.data.page, parsed.data.edits ?? null);
    if (!saved.ok) return extError(422, saved.reason, saved.message);
    return NextResponse.json(saved);
  } catch (error) {
    log('saving failed', error);
    return extError(500, 'server', "Couldn't save this job. Try again in a moment.");
  }
});
