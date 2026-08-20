import Link from 'next/link';
import { cookies } from 'next/headers';
import { cx } from '@/components/ui';
import type { NavKey } from '@/components/NavBar';
import { ThemeToggle } from '@/components/ThemeToggle';
import { WeaveMark } from '@/components/WeaveMark';

/**
 * Left sidebar for the signed-in app (feed / tracker / settings). Rendered once
 * by AppShell. Server Component — sign-out is a plain form POST, no client JS.
 *
 * Responsive without a drawer: a left column on md+, and a horizontal top strip
 * on narrow screens (the flex direction flips). The reskin can add a collapsible
 * drawer later; this keeps the structural pass simple.
 *
 * `isAdmin` gates the Admin link cosmetically only — the real boundary is the
 * server guard on /admin plus RLS.
 */
const LINKS: { key: NavKey; href: string; label: string }[] = [
  { key: 'feed', href: '/feed', label: 'Feed' },
  { key: 'tracker', href: '/tracker', label: 'Tracker' },
  { key: 'network', href: '/network', label: 'Network' },
  { key: 'settings', href: '/settings', label: 'Settings' },
];

export async function Sidebar({ active, isAdmin = false }: { active?: NavKey; isAdmin?: boolean }) {
  const theme = (await cookies()).get('theme')?.value === 'dark' ? 'dark' : 'light';
  const linkClass = (key: NavKey) =>
    cx(
      'shrink-0 rounded-lg px-3 py-2 text-sm font-medium transition',
      active === key
        ? 'bg-accent text-accent-fg'
        : 'text-muted hover:bg-border/50 hover:text-foreground',
    );

  return (
    <aside
      className={cx(
        'flex shrink-0 items-center gap-2 border-b border-border bg-surface px-4 py-3',
        'md:sticky md:top-0 md:h-screen md:w-52 md:flex-col md:items-stretch md:gap-1',
        'md:border-b-0 md:border-r md:px-3 md:py-4',
      )}
    >
      <Link
        href="/feed"
        className="mr-2 flex shrink-0 items-center gap-2 md:mb-3 md:mr-0 md:px-3"
      >
        <WeaveMark size={26} />
        <span className="text-lg font-bold lowercase tracking-tight">weave</span>
      </Link>

      <nav className="flex items-center gap-1 overflow-x-auto md:flex-col md:items-stretch md:overflow-visible">
        {LINKS.map((l) => (
          <Link key={l.key} href={l.href} className={linkClass(l.key)}>
            {l.label}
          </Link>
        ))}
        {isAdmin ? (
          <Link href="/admin/review" className={linkClass('admin')}>
            Admin
          </Link>
        ) : null}
      </nav>

      <div className="ml-auto flex shrink-0 items-center gap-1 md:ml-0 md:mt-auto">
        <ThemeToggle initialTheme={theme} />
        <form action="/auth/signout" method="post">
          <button
            type="submit"
            className="rounded-lg px-3 py-2 text-sm font-medium text-muted transition hover:bg-border/50 hover:text-foreground"
          >
            Sign out
          </button>
        </form>
      </div>
    </aside>
  );
}
