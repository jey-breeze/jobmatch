import Link from 'next/link';
import { redirect } from 'next/navigation';
import { TrackView } from '@/lib/analytics/TrackView';
import { createClient } from '@/lib/supabase/server';
import { DeleteAccount } from './DeleteAccount';

export default async function AccountSettingsPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect('/login');

  return (
    <div className="space-y-3.5">
      <TrackView event="settings_viewed" props={{ tab: 'account' }} />
      <p className="m-0 px-[3px] text-[12.5px] text-muted">
        Signed in as <span className="font-semibold text-foreground">{user.email}</span>. How Weavio
        handles your data is in the{' '}
        <Link href="/privacy" className="font-semibold text-accent-dark hover:underline">
          privacy policy
        </Link>
        .
      </p>
      {user.email ? (
        <DeleteAccount email={user.email} />
      ) : (
        <p className="m-0 px-[3px] text-[12.5px] text-muted">
          This account has no email address, so it can&rsquo;t confirm a deletion here. Contact us
          through the privacy policy to delete it.
        </p>
      )}
    </div>
  );
}
