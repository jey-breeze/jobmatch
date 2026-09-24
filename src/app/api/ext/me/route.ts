import { NextResponse, type NextRequest } from 'next/server';
import { authenticateExt } from '@/lib/ext/auth';

/**
 * GET /api/ext/me — who the extension is connected as.
 *
 * The extension calls this after the user pastes a token, to confirm the
 * connection and show "Connected as …". It is also the simplest end-to-end
 * check that token auth works.
 */

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const auth = await authenticateExt(request);
  if (!auth.ok) return auth.response;

  const { data: profile } = await auth.supabase
    .from('profiles')
    .select('email, full_name')
    .eq('id', auth.userId)
    .maybeSingle();

  return NextResponse.json({
    ok: true,
    email: profile?.email ?? null,
    name: profile?.full_name ?? null,
  });
}
