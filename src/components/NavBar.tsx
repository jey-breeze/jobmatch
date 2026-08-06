import Link from 'next/link';
import { cx } from '@/components/ui';

/**
 * Top app chrome for the signed-in area. Server Component — the sign-out
 * control is a plain form POSTing to the route handler, so no client JS is
 * required just to render the nav.
 */
export function NavBar({ active }: { active: 'feed' | 'settings' }) {
  const linkClass = (key: 'feed' | 'settings') =>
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
          <Link href="/feed" className="mr-1 text-sm font-semibold tracking-tight">
            JobMatch
          </Link>
          <nav className="flex items-center gap-1">
            <Link href="/feed" className={linkClass('feed')}>
              Feed
            </Link>
            <Link href="/settings" className={linkClass('settings')}>
              Settings
            </Link>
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
