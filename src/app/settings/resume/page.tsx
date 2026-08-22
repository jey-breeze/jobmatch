import { redirect } from 'next/navigation';
import { Alert, Card } from '@/components/ui';
import { createClient } from '@/lib/supabase/server';
import { EMPTY_RESUME_SIGNAL, type ResumeSignal } from '@/lib/types';
import { readOverrides } from '@/lib/resume/signal-merge';
import { CandidateProfileForm } from './CandidateProfileForm';
import { ReuploadForm } from './ReuploadForm';
import { TrackView } from '@/lib/analytics/TrackView';

// Loom tokens, so the pill adapts to light/dark without `dark:` overrides.
const STATUS_TONE: Record<string, string> = {
  parsed: 'bg-success/15 text-success',
  pending: 'bg-warning/15 text-warning-ink',
  failed: 'bg-danger/15 text-danger',
};

export default async function ResumeSettingsPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect('/login');

  const { data: resume, error } = await supabase
    .from('resumes')
    .select('*')
    .eq('user_id', user.id)
    .eq('is_active', true)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) {
    return <Alert tone="error">Failed to load your resume: {error.message}</Alert>;
  }

  const { data: profile, error: profileError } = await supabase
    .from('profiles')
    .select('resume_overrides')
    .eq('id', user.id)
    .maybeSingle();

  if (profileError) {
    return <Alert tone="error">Failed to load your profile: {profileError.message}</Alert>;
  }

  const signal: ResumeSignal | null =
    resume?.parse_status === 'parsed' && resume.parsed && typeof resume.parsed === 'object'
      ? { ...EMPTY_RESUME_SIGNAL, ...(resume.parsed as Partial<ResumeSignal>) }
      : null;

  return (
    <div className="space-y-4">
      <TrackView event="settings_viewed" props={{ tab: 'resume' }} />
      <Card>
        <h2 className="mb-3 text-sm font-semibold">Current resume</h2>
        {resume ? (
          <div className="space-y-3 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium">{resume.file_name ?? 'Unnamed file'}</span>
              <span
                className={`rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_TONE[resume.parse_status] ?? 'bg-border/60 text-muted'}`}
              >
                {resume.parse_status}
              </span>
            </div>
            {resume.parse_status === 'failed' && resume.parse_error ? (
              <Alert tone="error">{resume.parse_error}</Alert>
            ) : null}
            {signal ? null : (
              <p className="text-muted">
                {resume.parse_status === 'pending'
                  ? 'Still parsing — check back shortly.'
                  : 'No parsed signal available for this resume.'}
              </p>
            )}
          </div>
        ) : (
          <p className="text-sm text-muted">No resume on file yet.</p>
        )}
      </Card>

      {signal ? (
        <Card>
          <h2 className="text-sm font-semibold">Candidate profile</h2>
          <p className="mt-1 mb-4 text-xs text-muted">
            What we read off your résumé, and what every job is scored against. Correct anything
            that&rsquo;s wrong — a re-upload keeps your corrections. Years by field is the one
            worth filling in: it&rsquo;s what lets a job asking for three years in finance be
            answered.
          </p>
          <CandidateProfileForm parsed={signal} overrides={readOverrides(profile?.resume_overrides)} />
        </Card>
      ) : null}

      <Card>
        <ReuploadForm />
      </Card>
    </div>
  );
}
