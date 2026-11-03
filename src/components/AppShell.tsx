import type { ReactNode } from 'react';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import type { NavKey } from '@/components/NavBar';
import { ApplyCheck } from '@/components/ApplyCheck';
import { PrivacyNoticeBanner } from '@/components/PrivacyNoticeBanner';
import { Sidebar } from '@/components/Sidebar';
import { TimeZoneSync } from '@/components/TimeZoneSync';
import { cx } from '@/components/ui';
import { pageTimer } from '@/lib/timing';
import { PRIVACY_NOTICE, noticeToShow } from '@/lib/legal';

/**
 * Shared chrome + gate for every signed-in section (feed, settings, and the
 * sections to come — tracker, documents, network). Runs the auth and onboarding
 * gates once and renders the nav, so a new section is just a folder plus a
 * three-line `layout.tsx` that wraps its content in <AppShell active="…">.
 *
 * The onboarding gate used to live inline in feed/page.tsx; it belongs here so
 * every section inherits it rather than each re-implementing it. Real
 * authorization is still RLS + proxy.ts; this is the render-time gate.
 *
 * `maxWidth` lets a section pick its content width (settings is narrower than
 * the feed). Pass a literal Tailwind class so the scanner keeps it.
 */
export async function AppShell({
  active,
  maxWidth = 'max-w-5xl',
  children,
}: {
  active: NavKey;
  maxWidth?: string;
  children: ReactNode;
}) {
  const timer = pageTimer('shell');
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect('/login');
  timer.step('auth');

  const { data: profile } = await supabase
    .from('profiles')
    .select('onboarding_completed_at, is_admin, full_name, privacy_notice_seen')
    .eq('id', user.id)
    .maybeSingle();
  timer.step('profile');

  if (!profile?.onboarding_completed_at) redirect('/onboarding');
  timer.done({ section: active });

  const notice = noticeToShow(PRIVACY_NOTICE, profile.privacy_notice_seen);

  return (
    <div className="flex min-h-full flex-1 flex-col md:flex-row">
      <TimeZoneSync />
      <ApplyCheck userId={user.id} />
      <Sidebar
        active={active}
        isAdmin={Boolean(profile.is_admin)}
        userName={profile.full_name}
        userEmail={user.email ?? null}
      />
      <main className={cx('mx-auto w-full flex-1 px-4 py-6 sm:px-6', maxWidth)}>
        {notice ? <PrivacyNoticeBanner notice={notice} /> : null}
        {children}
      </main>
    </div>
  );
}
