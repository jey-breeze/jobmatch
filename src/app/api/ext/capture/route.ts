import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { authenticateExt } from '@/lib/ext/auth';
import { saveCapture } from '@/lib/ext/save-capture';
import { rawPageSchema } from '@/lib/ingestion/capture';

/**
 * POST /api/ext/capture: save the job on the current page to the user's feed.
 *
 * Body: `{ page: RawPage }`, exactly what extension/src/collect.ts gathered.
 * The server interprets it (known-ATS API, JSON-LD, or page text), finds or
 * inserts the job, and scores it for this user. See src/lib/ext/save-capture.ts.
 *
 * 200 { ok: true, jobId, score, alreadyExisted, title, company, location,
 *       looksLikeJob, extraction }
 * 400 malformed body · 401 bad token · 413 too large
 * 422 { ok: false, error: 'bad_url' | 'no_title' | 'no_company', message }
 * 500 { ok: false, error: 'server', message }
 */

export const dynamic = 'force-dynamic';
// Up to two guarded LLM calls (page reading, cold-start score) plus an ATS
// lookup; comfortably inside a minute, far outside the default.
export const maxDuration = 60;

/** The payload's own caps (rawPageSchema) total about 2.1 MB. */
const MAX_BODY_BYTES = 2_500_000;

const bodySchema = z.object({ page: rawPageSchema });

export async function POST(request: NextRequest) {
  const auth = await authenticateExt(request);
  if (!auth.ok) return auth.response;

  const length = Number(request.headers.get('content-length') ?? 0);
  if (length > MAX_BODY_BYTES) {
    return NextResponse.json({ ok: false, error: 'too_large', message: 'This page is too large to save.' }, { status: 413 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: 'bad_request', message: 'The request was not valid JSON.' }, { status: 400 });
  }
  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: 'bad_request', message: "The extension sent a page Weave couldn't read. Update the extension." },
      { status: 400 },
    );
  }

  try {
    const saved = await saveCapture(auth.supabase, auth.userId, parsed.data.page);
    if (!saved.ok) {
      return NextResponse.json({ ok: false, error: saved.reason, message: saved.message }, { status: 422 });
    }
    return NextResponse.json(saved);
  } catch (error) {
    console.error(`[ext-capture] saving for ${auth.userId} failed:`, error);
    return NextResponse.json(
      { ok: false, error: 'server', message: "Couldn't save this job. Try again in a moment." },
      { status: 500 },
    );
  }
}
