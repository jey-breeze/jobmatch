import Link from 'next/link';
import { cx } from '@/components/ui';
import { WeaveMark } from '@/components/WeaveMark';
import { Wordmark } from '@/components/Wordmark';

/**
 * Top app chrome for the signed-in area. Server Component — the sign-out
 * control is a plain form POSTing to the route handler, so no client JS is
 * required just to render the nav.
 */
export type NavKey =
  | 'home'
  | 'feed'
  | 'resume-builder'
  | 'cover-letter-builder'
  | 'interview-coach'
  | 'tracker'
  | 'network'
  // The extension page has no sidebar link (Home's banner and toolkit, and
  // Settings, lead there), so nothing is highlighted on it.
  | 'extension'
  | 'settings'
  | 'admin';

/**
 * `isAdmin` gates the Admin link. This is cosmetic only (§4f layer 4) — the real
 * boundary is the server-side guard on /admin routes plus RLS on the data. Never
 * pass true without an actual admin check upstream.
 */
export function NavBar({ active, isAdmin = false }: { active?: NavKey; isAdmin?: boolean }) {
  const linkClass = (key: NavKey) =>
    cx(
      'rounded-lg px-3 py-1.5 text-sm font-medium transition',
      active === key
        ? 'bg-accent text-accent-fg'
        : 'text-muted hover:bg-border/50 hover:text-foreground',
    );

  return (
    <header className="sticky top-0 z-10 border-b border-border bg-surface/80 backdrop-blur">
      <div className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
        <div className="flex items-center gap-2 sm:gap-4">
          <Link href="/feed" className="mr-1 flex items-center gap-2">
            <WeaveMark size={22} />
            <Wordmark className="text-[23px]" />
          </Link>
          <nav className="flex items-center gap-1">
            <Link href="/feed" className={linkClass('feed')}>
              Feed
            </Link>
            <Link href="/tracker" className={linkClass('tracker')}>
              Tracker
            </Link>
            <Link href="/settings" className={linkClass('settings')}>
              Settings
            </Link>
            {isAdmin ? (
              <Link href="/admin/review" className={linkClass('admin')}>
                Admin
              </Link>
            ) : null}
          </nav>
        </div>
        <form action="/auth/signout" method="post">
          <button
            type="submit"
            className="rounded-lg px-3 py-1.5 text-sm font-medium text-muted transition hover:bg-border/50 hover:text-foreground"
          >
            Sign out
          </button>
        </form>
      </div>
    </header>
  );
}
