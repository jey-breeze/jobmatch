import { redirect } from 'next/navigation';
import Link from 'next/link';

import { createClient } from '@/lib/supabase/server';
import { entitlementStatus } from '@/lib/entitlements/status';
import { isVoiceEnabled } from '@/lib/voice';
import { TrackView } from '@/lib/analytics/TrackView';
import { CoachClient } from './CoachClient';

// The end-of-session scoring pass runs on Sonnet and can take longer than the
// platform default; raise the ceiling for every Server Action on this route.
export const maxDuration = 60;

interface PageProps {
  searchParams: Promise<{ job_id?: string; application_id?: string }>;
}

function EmptyState({
  title,
  body,
  href,
  cta,
}: {
  title: string;
  body: string;
  href: string;
  cta: string;
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-4 py-24 text-center">
      <p className="text-lg font-semibold text-foreground">{title}</p>
      <p className="max-w-xs text-sm text-muted">{body}</p>
      <Link
        href={href}
        className="rounded-md bg-accent px-4 py-2 text-sm font-semibold text-accent-fg hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
      >
        {cta}
      </Link>
    </div>
  );
}

export default async function InterviewCoachPage({ searchParams }: PageProps) {
  const { job_id: jobId, application_id: applicationId } = await searchParams;

  if (!jobId) {
    return (
      <EmptyState
        title="No job selected"
        body="Open a job from your feed and click Practice interview to get started."
        href="/feed"
        cta="Go to feed"
      />
    );
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect('/login');

  const [jobRow, matchRow, resumeRow, status, drillStatus, priorCount] = await Promise.all([
    supabase.from('jobs').select('title, company, location, synopsis').eq('id', jobId).maybeSingle(),
    supabase
      .from('job_matches')
      .select('score')
      .eq('user_id', user.id)
      .eq('job_id', jobId)
      .maybeSingle(),
    supabase
      .from('resumes')
      .select('parse_status')
      .eq('user_id', user.id)
      .eq('is_active', true)
      .maybeSingle(),
    entitlementStatus(supabase, user.id, 'coach_sessions'),
    entitlementStatus(supabase, user.id, 'coach_drill'),
    supabase
      .from('coach_sessions')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', user.id)
      .eq('job_id', jobId),
  ]);

  if (!jobRow.data) {
    return (
      <EmptyState
        title="Job not found"
        body="This job may have been removed. Return to the feed to pick another."
        href="/feed"
        cta="Back to feed"
      />
    );
  }
  if (!resumeRow.data) {
    return (
      <EmptyState
        title="No resume on file"
        body="Upload a resume in Settings → Resume before practicing."
        href="/settings/resume"
        cta="Go to settings"
      />
    );
  }
  if (resumeRow.data.parse_status !== 'parsed') {
    return (
      <EmptyState
        title={resumeRow.data.parse_status === 'pending' ? 'Reading your resume' : 'Resume not readable'}
        body={
          resumeRow.data.parse_status === 'pending'
            ? 'We are still reading your uploaded resume. Try again in a moment.'
            : 'We could not read your resume. Re-upload it in Settings → Resume.'
        }
        href="/settings/resume"
        cta="Go to settings"
      />
    );
  }

  const job = jobRow.data;

  return (
    <>
      <TrackView event="studio_viewed" props={{ tool: 'interview_coach' }} />
      <CoachClient
        job={{
          jobId,
          applicationId: applicationId ?? null,
          title: job.title,
          company: job.company,
          location: job.location ?? null,
          score: matchRow.data?.score ?? null,
          synopsis: job.synopsis ?? null,
        }}
        status={status}
        drillRemaining={drillStatus.remaining}
        priorSessionCount={priorCount.count ?? 0}
        voiceEnabled={isVoiceEnabled()}
      />
    </>
  );
}
