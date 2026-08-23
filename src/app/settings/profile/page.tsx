import { redirect } from 'next/navigation';
import { Alert, Card } from '@/components/ui';
import { createClient } from '@/lib/supabase/server';
import { loadScoringState } from '@/lib/matching/score';
import type { Profile } from '@/lib/types';
import { ProfileForm } from './ProfileForm';
import { StartFreshButton } from './StartFreshButton';

export default async function ProfileSettingsPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect('/login');

  // The dialog names the number of decisions at stake — "57 decisions" lands
  // where "your preferences" does not.
  const state = await loadScoringState(supabase, user.id);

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
    <div className="space-y-4">
      <Card>
        <p className="mb-4 text-sm text-muted">
          Every onboarding answer, editable in one place. This drives your match scoring
          directly.
        </p>
        <ProfileForm profile={profile as Profile} />
      </Card>

      <Card>
        <h2 className="text-sm font-semibold">Start fresh</h2>
        <p className="mt-1 mb-3 text-sm text-muted">
          Weave learns what you like from every approve, deny, and apply. If your search has
          changed direction, reset that memory. Your decisions and applications are kept.
        </p>
        <StartFreshButton decisionCount={state.decision_count} />
      </Card>
    </div>
  );
}
