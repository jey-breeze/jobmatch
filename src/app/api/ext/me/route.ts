import { NextResponse } from 'next/server';
import { extRoute } from '@/lib/ext/route';

/**
 * GET /api/ext/me — who the extension is connected as.
 *
 * The extension calls this after the user pastes a token, to confirm the
 * connection and show "Connected as …". It is also the simplest end-to-end
 * check that token auth works. Rate-limited in the generous `read` bucket;
 * every response carries X-Weave-Request-Id (src/lib/ext/route.ts).
 */

export const dynamic = 'force-dynamic';

export const GET = extRoute('me', 'read', async (_request, { userId, supabase, log }) => {
  const { data: profile, error } = await supabase
    .from('profiles')
    .select('email, full_name')
    .eq('id', userId)
    .maybeSingle();
  // The token already proved who this is; a missing name is only cosmetic.
  if (error) log(`reading the profile failed: ${error.message}`);

  return NextResponse.json({
    ok: true,
    email: profile?.email ?? null,
    name: profile?.full_name ?? null,
  });
});
