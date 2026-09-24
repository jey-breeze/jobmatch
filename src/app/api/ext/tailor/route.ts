import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { authenticateExt } from '@/lib/ext/auth';
import { RESUME_FORMATS, TAILOR_HEADERS, TAILOR_MODES } from '@/lib/ext/protocol';
import { tailorForExtension } from '@/lib/ext/tailor';

/**
 * POST /api/ext/tailor: a résumé tailored to a saved job, as a file.
 *
 * Body: `{ jobId, mode: 'polish' | 'rewrite', format: 'pdf' | 'docx' }`, where
 * jobId came back from /api/ext/capture.
 *
 * 200  the PDF or DOCX bytes; Content-Disposition names the file, and the
 *      X-Weave-* headers (protocol.ts TAILOR_HEADERS) carry the filename,
 *      ATS score and saved document id
 * 400  malformed · 401 bad token
 * 402 upgrade · 404 not_found · 409 no_resume · 429 limit · 502 tailor_failed ·
 * 503 unavailable, each as { ok: false, error, message }
 * 500  { ok: false, error: 'server', message }
 */

export const dynamic = 'force-dynamic';
// The tailor is one Sonnet call that takes about a minute on a full résumé
// (53 s measured), plus rendering. Leave it room.
export const maxDuration = 120;

const bodySchema = z.object({
  jobId: z.string().uuid(),
  mode: z.enum(TAILOR_MODES),
  format: z.enum(RESUME_FORMATS),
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
    return NextResponse.json(
      { ok: false, error: 'bad_request', message: 'Choose a format (PDF or Word) and a tailoring style.' },
      { status: 400 },
    );
  }

  try {
    const file = await tailorForExtension(auth.supabase, auth.userId, parsed.data);
    if (!file.ok) {
      return NextResponse.json({ ok: false, error: file.error, message: file.message }, { status: file.status });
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
    console.error(`[ext-tailor] tailoring for ${auth.userId} failed:`, error);
    return NextResponse.json(
      { ok: false, error: 'server', message: "Couldn't tailor your résumé. Try again in a moment." },
      { status: 500 },
    );
  }
}
