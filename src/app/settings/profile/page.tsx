import { redirect } from 'next/navigation';
import { Alert } from '@/components/ui';
import { createClient } from '@/lib/supabase/server';
import { loadScoringState } from '@/lib/matching/score';
import type { Profile } from '@/lib/types';
import { ZoneBubble } from '@/components/ZoneBubble';
import { TrackView } from '@/lib/analytics/TrackView';
import { ProfileForm } from './ProfileForm';
import { StartFreshButton } from './StartFreshButton';
import { DreamCompanies } from './DreamCompanies';
import { loadDreamCompanies } from '@/lib/dream-companies-db';

export default async function ProfileSettingsPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect('/login');

  // The dialog names the number of decisions at stake — "57 decisions" lands
  // where "your preferences" does not.
  const [state, dream] = await Promise.all([
    loadScoringState(supabase, user.id),
    loadDreamCompanies(supabase).then(
      (list) => ({ list, error: null }),
      (e: unknown) => ({ list: [], error: e instanceof Error ? e.message : String(e) }),
    ),
  ]);

  const { data: profile, error } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', user.id)
    .maybeSingle();

  if (error) {
    return <Alert tone="error">Failed to load your profile: {error.message}</Alert>;
  }
  if (!profile) {
    return <Alert tone="error">No profile found for this account.</Alert>;
  }

  return (
    <div className="space-y-3.5">
      <TrackView event="settings_viewed" props={{ tab: 'profile' }} />

      <p className="m-0 px-[3px] text-[12.5px] text-muted">
        What you&rsquo;re looking for. This filters and ranks every job in your feed.
      </p>

      <ProfileForm profile={profile as Profile} />

      <ZoneBubble label="Dream companies" id="dream">
        {dream.error ? <Alert tone="error">{dream.error}</Alert> : <DreamCompanies list={dream.list} />}
      </ZoneBubble>

      {/* Quiet, and last: this is the destructive one, and it is not what
          anyone came to Settings to do. Same relationship as the Tracker's
          Closed column. */}
      <ZoneBubble label="Start fresh" quiet>
        <div className="rounded-[11px] border border-border bg-surface px-[15px] py-[13px]">
          <p className="m-0 mb-3 text-[12.5px] text-muted">
            Weavio learns what you like from every save, apply, and deny. If your search has
            changed direction, reset that memory. Your decisions and applications are kept.
          </p>
          <StartFreshButton decisionCount={state.decision_count} />
        </div>
      </ZoneBubble>
    </div>
  );
}
