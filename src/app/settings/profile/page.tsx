import { redirect } from 'next/navigation';
import { Alert, Card } from '@/components/ui';
import { createClient } from '@/lib/supabase/server';
import type { Profile } from '@/lib/types';
import { ProfileForm } from './ProfileForm';

export default async function ProfileSettingsPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect('/login');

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
    <Card>
      <p className="mb-4 text-sm text-muted">
        Every onboarding answer, editable in one place. This drives your match scoring
        directly.
      </p>
      <ProfileForm profile={profile as Profile} />
    </Card>
  );
}
