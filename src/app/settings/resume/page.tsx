import { redirect } from 'next/navigation';
import { Alert } from '@/components/ui';
import { createClient } from '@/lib/supabase/server';
import { EMPTY_RESUME_SIGNAL, type ResumeSignal } from '@/lib/types';
import { readOverrides } from '@/lib/resume/signal-merge';
import { CandidateProfileForm } from './CandidateProfileForm';
import { ResumeFileCard } from './ResumeFileCard';
import { TrackView } from '@/lib/analytics/TrackView';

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
    <div className="space-y-3.5">
      <TrackView event="settings_viewed" props={{ tab: 'resume' }} />

      <ResumeFileCard
        fileName={resume?.file_name ?? null}
        status={(resume?.parse_status as 'parsed' | 'pending' | 'failed' | null) ?? null}
        parseError={resume?.parse_error ?? null}
      />

      <p className="m-0 px-[3px] text-[12.5px] text-muted">
        What we read off your resume. Every job is scored against this, so correct anything
        that&rsquo;s wrong.
      </p>

      {signal ? (
        <CandidateProfileForm
          parsed={signal}
          overrides={readOverrides(profile?.resume_overrides)}
        />
      ) : (
        <p className="m-0 rounded-[11px] border border-dashed border-border px-4 py-6 text-center text-[12.5px] text-muted">
          {resume?.parse_status === 'pending'
            ? 'Still reading your resume. Check back shortly.'
            : resume
              ? 'Nothing parsed from this file yet.'
              : 'Upload a resume to get your feed scored.'}
        </p>
      )}
    </div>
  );
}
