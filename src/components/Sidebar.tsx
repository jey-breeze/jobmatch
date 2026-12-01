import Link from 'next/link';
import { cookies } from 'next/headers';
import { cx } from '@/components/ui';
import type { NavKey } from '@/components/NavBar';
import { MobileNav } from '@/components/MobileNav';
import { ThemeToggle } from '@/components/ThemeToggle';
import { WeaveMark } from '@/components/WeaveMark';
import { Wordmark } from '@/components/Wordmark';

/**
 * Left sidebar for the signed-in app. Desktop: a fixed left column. Mobile: a
 * top bar with a slide-out drawer (MobileNav). Both render the same
 * SidebarInner content. Server Component — reads the theme cookie for the
 * toggle; sign-out is a plain form POST.
 */
const LINKS: { key: NavKey; href: string; label: string; badge?: string }[] = [
  { key: 'home', href: '/home', label: 'Home' },
  { key: 'feed', href: '/feed', label: 'Feed' },
  // The studio block sits between Feed and Tracker deliberately: it mirrors
  // the workflow (find a role -> build the application -> track it), and the
  // middle of a menu is the low-salience zone anyway — serial-position
  // research says the first and last slots carry the attention, and those
  // stay Home and Settings. Order within the block is application order.
  { key: 'resume-builder', href: '/studio/resume', label: 'Resume Builder' },
  { key: 'cover-letter-builder', href: '/studio/cover-letter', label: 'Cover Letter Builder' },
  // "More soon", not the coach card's "More coming soon": the longer pill
  // doesn't fit beside the label in the sidebar's width.
  { key: 'interview-coach', href: '/studio/coach', label: 'Interview Coach', badge: 'More soon' },
  { key: 'tracker', href: '/tracker', label: 'Tracker' },
  { key: 'network', href: '/network', label: 'Network' },
  { key: 'extension', href: '/extension', label: 'Browser Extension', badge: 'New' },
  { key: 'settings', href: '/settings', label: 'Settings' },
];

const ACTIVE_PILL =
  'text-accent-fg [background-image:linear-gradient(180deg,var(--accent-strong),var(--accent-dark))] shadow-[0_1px_2px_rgba(42,35,32,0.15)]';

function initialsOf(nameOrEmail: string): string {
  const base = nameOrEmail.includes('@') ? nameOrEmail.split('@')[0] : nameOrEmail;
  return base
    .split(/[\s._-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((s) => s[0]?.toUpperCase() ?? '')
    .join('');
}

export async function Sidebar({
  active,
  isAdmin = false,
  userName,
  userEmail,
}: {
  active?: NavKey;
  isAdmin?: boolean;
  userName?: string | null;
  userEmail?: string | null;
}) {
  const theme = (await cookies()).get('theme')?.value === 'dark' ? 'dark' : 'light';

  const inner = (
    <SidebarInner
      active={active}
      isAdmin={isAdmin}
      theme={theme}
      userName={userName}
      userEmail={userEmail}
    />
  );

  return (
    <>
      <aside className="sticky top-0 hidden h-screen w-56 shrink-0 border-r border-border bg-surface md:block">
        {inner}
      </aside>
      <MobileNav>{inner}</MobileNav>
    </>
  );
}

function SidebarInner({
  active,
  isAdmin,
  theme,
  userName,
  userEmail,
}: {
  active?: NavKey;
  isAdmin: boolean;
  theme: 'light' | 'dark';
  userName?: string | null;
  userEmail?: string | null;
}) {
  const linkClass = (key: NavKey) =>
    cx(
      'flex items-center rounded-xl px-3 py-2 text-sm transition',
      active === key
        ? cx('font-semibold', ACTIVE_PILL)
        : 'font-medium text-foreground/75 hover:bg-border/50 hover:text-foreground',
    );

  const displayName = userName?.trim() || userEmail?.split('@')[0] || 'Your account';
  const initials = initialsOf(userName?.trim() || userEmail || 'W');

  return (
    <div className="flex h-full flex-col gap-1 px-3 py-4">
      <Link href="/feed" className="mb-3 flex items-center gap-2 px-2">
        <WeaveMark size={26} />
        <Wordmark className="text-[26px]" />
      </Link>

      <nav className="flex flex-col gap-1">
        {LINKS.map((l) => (
          <div key={l.key} className="flex flex-col gap-1">
            <Link href={l.href} className={linkClass(l.key)}>
              <span className="min-w-0 flex-1 truncate">{l.label}</span>
              {l.badge ? (
                // Always a live link, never a grayed stub: dead-looking nav
                // erodes trust; an honest "soon" does not. On the active pill
                // the badge switches to light-on-accent so it stays readable.
                <span
                  className={cx(
                    'ml-1.5 shrink-0 rounded-full px-1.5 py-0.5 text-[9.5px] font-semibold uppercase',
                    active === l.key ? 'bg-white/20 text-accent-fg' : 'bg-accent/10 text-accent',
                  )}
                >
                  {l.badge}
                </span>
              ) : null}
            </Link>
            {/* Secondary link under the coach, not a top-level item: the story
                bank is a companion to practice, reachable but not competing for
                the eye with the main sections. */}
            {l.key === 'interview-coach' ? (
              <Link
                href="/studio/coach/stories"
                className="ml-3 rounded-lg px-3 py-1.5 text-[13px] font-medium text-foreground/60 transition hover:bg-border/50 hover:text-foreground"
              >
                Story bank
              </Link>
            ) : null}
          </div>
        ))}
        {isAdmin ? (
          <Link href="/admin/review" className={linkClass('admin')}>
            Admin
          </Link>
        ) : null}
      </nav>

      <div className="mt-auto flex flex-col gap-2 pt-3">
        <div className="flex items-center justify-between px-1">
          <ThemeToggle initialTheme={theme} />
          <form action="/auth/signout" method="post">
            <button
              type="submit"
              className="rounded-lg px-2 py-1.5 text-xs font-medium text-muted transition hover:bg-border/50 hover:text-foreground"
            >
              Sign out
            </button>
          </form>
        </div>
        <div className="flex items-center gap-2.5 rounded-xl px-1 py-1">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-accent/15 text-xs font-bold text-accent">
            {initials || 'W'}
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold">{displayName}</p>
            {userEmail ? <p className="truncate text-xs text-muted">{userEmail}</p> : null}
          </div>
        </div>
      </div>
    </div>
  );
}
