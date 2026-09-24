import { NextResponse } from 'next/server';
import { profileFromRow } from '@/lib/application-profile';
import { extError, extRoute } from '@/lib/ext/route';
import type { ProfileResponse } from '@/lib/ext/protocol';

/**
 * GET /api/ext/profile: the token user's application profile, for the
 * extension's autofill (extension plan Step 3). `profile` is null until they
 * save one in Settings → Applications. Read with the service client, scoped to
 * the token's user.
 *
 * 200 ProfileResponse · 401 bad token · 429 rate_limited
 * 500 { ok: false, error: 'server', message }
 * Every response carries X-Weave-Request-Id (src/lib/ext/route.ts).
 */

export const dynamic = 'force-dynamic';

export const GET = extRoute('profile', 'read', async (_request, { userId, supabase, log }) => {
  const { data, error } = await supabase
    .from('application_profiles')
    .select('*')
    .eq('user_id', userId)
    .maybeSingle();
  if (error) {
    log(`reading the application profile failed: ${error.message}`);
    return extError(500, 'server', "Couldn't load your application details.");
  }

  const body: ProfileResponse = { ok: true, profile: data ? profileFromRow(data) : null };
  return NextResponse.json(body, { headers: { 'Cache-Control': 'no-store' } });
});
