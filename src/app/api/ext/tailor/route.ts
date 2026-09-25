import { NextResponse } from 'next/server';
import { z } from 'zod';
import { extError, extRoute } from '@/lib/ext/route';
import { RESUME_FORMATS, TAILOR_HEADERS, TAILOR_MODES } from '@/lib/ext/protocol';
import { tailorForExtension } from '@/lib/ext/tailor';
import { isValidTimeZone } from '@/lib/timezone';

/**
 * POST /api/ext/tailor: a résumé tailored to a saved job, as a file.
 *
 * Body: `{ jobId, mode: 'polish' | 'rewrite', format: 'pdf' | 'docx', timeZone? }`, where
 * jobId came back from /api/ext/capture.
 *
 * 200  the PDF or DOCX bytes; Content-Disposition names the file, and the
 *      X-Weave-* headers (protocol.ts TAILOR_HEADERS) carry the filename,
 *      ATS score and saved document id
 * 400  malformed · 401 bad token
 * 402 upgrade · 404 not_found · 409 no_resume · 429 limit (the LLM budget) or
 * rate_limited · 502 tailor_failed · 503 unavailable, each as
 * { ok: false, error, message }
 * 500  { ok: false, error: 'server', message }
 * Every response carries X-Weave-Request-Id (src/lib/ext/route.ts).
 */

export const dynamic = 'force-dynamic';
// The tailor is one Sonnet call that takes about a minute on a full résumé
// (53 s measured), plus rendering. Leave it room.
export const maxDuration = 120;

const bodySchema = z.object({
  jobId: z.string().uuid(),
  mode: z.enum(TAILOR_MODES),
  format: z.enum(RESUME_FORMATS),
  // Names the file's month in the user's zone. Optional; anything the
  // runtime doesn't recognise is dropped rather than refused.
  timeZone: z.string().max(64).optional(),
});

export const POST = extRoute('tailor', 'tailor', async (request, { userId, supabase, log }) => {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return extError(400, 'bad_request', 'The request was not valid JSON.');
  }
  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) {
    return extError(400, 'bad_request', 'Choose a format (PDF or Word) and a tailoring style.');
  }

  try {
    const { timeZone, ...rest } = parsed.data;
    const file = await tailorForExtension(supabase, userId, {
      ...rest,
      ...(timeZone && isValidTimeZone(timeZone) ? { timeZone } : {}),
    });
    if (!file.ok) {
      if (file.status >= 500) log(`tailor ended in ${file.error}: ${file.message}`);
      return extError(file.status, file.error, file.message);
    }
    return new NextResponse(new Uint8Array(file.bytes), {
      status: 200,
      headers: {
        'Content-Type': file.mime,
        'Content-Disposition': `attachment; filename="${file.filename}"`,
        'Cache-Control': 'no-store',
        [TAILOR_HEADERS.filename]: file.filename,
        [TAILOR_HEADERS.atsScore]: String(file.atsScore),
        ...(file.documentId ? { [TAILOR_HEADERS.documentId]: file.documentId } : {}),
      },
    });
  } catch (error) {
    log('tailoring failed', error);
    return extError(500, 'server', "Couldn't tailor your résumé. Try again in a moment.");
  }
});
