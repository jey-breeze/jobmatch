import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import type { Database } from '@/lib/db';
import { pageTimer } from '@/lib/timing';

/**
 * Next.js 16 renamed Middleware to Proxy. This refreshes the Supabase auth
 * session on every request and gates the signed-in area.
 *
 * Note: this is an optimistic redirect for UX. Real authorization is enforced
 * by RLS in Postgres and by per-page `getUser()` checks.
 */

// `/api/ext` is the browser extension's API. Its requests carry a bearer token,
// not a session cookie, so redirecting them to /login would break every call;
// each route authenticates the token itself (src/lib/ext/auth.ts).
const PUBLIC_PREFIXES = ['/login', '/signup', '/reset', '/auth', '/api/cron', '/api/ext', '/privacy'];

// `/` is the marketing landing page: it shows a signed-out pitch and redirects
// signed-in users itself. It must be matched EXACTLY — every pathname starts
// with '/', so putting it in the prefix list would make the whole app public.
const PUBLIC_EXACT = new Set(['/']);

export async function proxy(request: NextRequest) {
  const timer = pageTimer('proxy');
  let response = NextResponse.next({ request });

  const supabase = createServerClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          for (const { name, value } of cookiesToSet) {
            request.cookies.set(name, value);
          }
          response = NextResponse.next({ request });
          for (const { name, value, options } of cookiesToSet) {
            response.cookies.set(name, value, options);
          }
        },
      },
    },
  );

  // Do not run code between createServerClient and getUser() — it invalidates
  // the refresh and causes random logouts.
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { pathname } = request.nextUrl;
  if (!pathname.startsWith('/api')) timer.done({ path: pathname, signed_in: Boolean(user) });

  const isPublic =
    PUBLIC_EXACT.has(pathname) || PUBLIC_PREFIXES.some((p) => pathname.startsWith(p));

  if (!user && !isPublic) {
    // `next` keeps the query string, so a link to one role (`/feed?job=…`)
    // opens that role after signing in instead of the plain feed; the login
    // URL itself carries only `next`.
    const url = request.nextUrl.clone();
    url.pathname = '/login';
    url.search = '';
    url.searchParams.set('next', pathname + request.nextUrl.search);
    return NextResponse.redirect(url);
  }

  if (user && (pathname === '/login' || pathname === '/signup')) {
    const url = request.nextUrl.clone();
    url.pathname = '/home';
    url.search = '';
    return NextResponse.redirect(url);
  }

  return response;
}

// `_vercel` is skipped so Web Analytics' script and page-view beacons at
// /_vercel/insights reach Vercel for signed-out visitors too, instead of
// being redirected to /login.
export const config = {
  matcher: ['/((?!_next/static|_next/image|_vercel|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)'],
};
