import { redirect } from 'next/navigation';
import { createClient, getUser } from '@/lib/supabase/server';
import { Alert } from '@/components/ui';
import { OnboardingWizard } from './OnboardingWizard';
import type { Profile } from '@/lib/types';
import type { ResumeSummary } from './actions';

function emptyProfile(userId: string, email: string | null): Profile {
  return {
    id: userId,
    email,
    full_name: null,
    target_titles: [],
    seniority: [],
    industries: [],
    locations: [],
    remote_modes: [],
    min_salary: null,
    salary_currency: 'USD',
    company_sizes: [],
    dealbreakers: [],
    onboarding_completed_at: null,
  };
}

export default async function OnboardingPage({
  searchParams,
}: {
  searchParams: Promise<{ step?: string }>;
}) {
  const user = await getUser();
  if (!user) {
    redirect('/login?next=/onboarding');
  }

  const supabase = await createClient();

  const [{ data: profileRow, error: profileError }, { data: resumeRow }] = await Promise.all([
    supabase.from('profiles').select('*').eq('id', user.id).maybeSingle(),
    supabase
      .from('resumes')
      .select('id, file_name, parse_status')
      .eq('user_id', user.id)
      .eq('is_active', true)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);

  if (profileError) {
    return (
      <div className="flex flex-1 items-center justify-center p-6">
        <div className="w-full max-w-xl">
          <Alert tone="error">Could not load your profile: {profileError.message}</Alert>
        </div>
      </div>
    );
  }

  const profile: Profile = profileRow ?? emptyProfile(user.id, user.email ?? null);
  const activeResume: ResumeSummary | null = resumeRow ?? null;

  const { step: stepParam } = await searchParams;
  const initialStep = Number.parseInt(stepParam ?? '1', 10);

  return (
    <div className="flex flex-1 items-start justify-center p-6 py-12">
      <OnboardingWizard
        profile={profile}
        initialStep={Number.isNaN(initialStep) ? 1 : initialStep}
        activeResume={activeResume}
      />
    </div>
  );
}
