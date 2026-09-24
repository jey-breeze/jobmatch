import { NextResponse, type NextRequest } from 'next/server';
import { profileFromRow } from '@/lib/application-profile';
import { authenticateExt } from '@/lib/ext/auth';
import type { ProfileResponse } from '@/lib/ext/protocol';

/**
 * GET /api/ext/profile: the token user's application profile, for the
 * extension's autofill (extension plan Step 3). `profile` is null until they
 * save one in Settings → Applications. Read with the service client, scoped to
 * the token's user.
 *
 * 200 ProfileResponse · 401 bad token · 500 { ok: false, error: 'server' }
 */

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const auth = await authenticateExt(request);
  if (!auth.ok) return auth.response;

  const { data, error } = await auth.supabase
    .from('application_profiles')
    .select('*')
    .eq('user_id', auth.userId)
    .maybeSingle();
  if (error) {
    console.error(`[ext-profile] reading ${auth.userId} failed: ${error.message}`);
    return NextResponse.json({ ok: false, error: 'server', message: "Couldn't load your application details." }, { status: 500 });
  }

  const body: ProfileResponse = { ok: true, profile: data ? profileFromRow(data) : null };
  return NextResponse.json(body, { headers: { 'Cache-Control': 'no-store' } });
}
