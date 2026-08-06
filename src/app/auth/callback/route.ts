import { NextResponse, type NextRequest } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { resolvePostAuthRedirect } from '../resolve-redirect';

/**
 * Exchanges the PKCE `code` from a magic-link or signup confirmation email
 * for a session, then routes the user to onboarding or the feed.
 */
export async function GET(request: NextRequest) {
  const { searchParams, origin } = request.nextUrl;
  const code = searchParams.get('code');
  const next = searchParams.get('next');

  if (!code) {
    const url = new URL('/login', origin);
    url.searchParams.set('error', 'Missing sign-in code. Request a new link and try again.');
    return NextResponse.redirect(url);
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.exchangeCodeForSession(code);

  if (error) {
    const url = new URL('/login', origin);
    url.searchParams.set('error', error.message);
    return NextResponse.redirect(url);
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    const url = new URL('/login', origin);
    url.searchParams.set('error', 'Sign-in failed. Please try again.');
    return NextResponse.redirect(url);
  }

  const destination = await resolvePostAuthRedirect(supabase, user.id, next);
  return NextResponse.redirect(new URL(destination, origin));
}
