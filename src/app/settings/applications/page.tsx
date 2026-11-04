import { redirect } from 'next/navigation';
import { Alert } from '@/components/ui';
import { TrackView } from '@/lib/analytics/TrackView';
import { draftApplicationProfile, profileFromRow, type ApplicationProfile } from '@/lib/application-profile';
import { createClient } from '@/lib/supabase/server';
import { ApplicationProfileForm } from './ApplicationProfileForm';

/**
 * Settings → Applications: the details job applications ask for, which the
 * browser extension fills in (extension plan Step 3). Until the user saves,
 * the form starts from a draft of what Weavio already knows.
 */
export default async function ApplicationSettingsPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect('/login');

  const [saved, profile, resume] = await Promise.all([
    supabase.from('application_profiles').select('*').eq('user_id', user.id).maybeSingle(),
    supabase.from('profiles').select('full_name, email, dealbreakers').eq('id', user.id).maybeSingle(),
    supabase
      .from('resumes')
      .select('raw_text')
      .eq('user_id', user.id)
      .eq('is_active', true)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);

  const failed = saved.error ?? profile.error ?? resume.error;
  if (failed) return <Alert tone="error">Failed to load your application details: {failed.message}</Alert>;

  let initial: ApplicationProfile;
  if (saved.data) {
    initial = profileFromRow(saved.data);
  } else {
    initial = draftApplicationProfile({
      fullName: profile.data?.full_name ?? null,
      email: profile.data?.email ?? user.email ?? null,
      resumeText: resume.data?.raw_text ?? null,
    });
  }

  return (
    <div className="space-y-3.5">
      <TrackView event="settings_viewed" props={{ tab: 'applications' }} />
      <p className="m-0 px-[3px] text-[12.5px] text-muted">
        What job applications ask for. The Weavio browser extension fills these in on application
        forms for you to check; it never submits anything.
      </p>
      <ApplicationProfileForm
        initial={initial}
        isDraft={!saved.data}
        sponsorshipDealbreakerOn={(profile.data?.dealbreakers ?? []).includes('no_sponsorship')}
      />
    </div>
  );
}
