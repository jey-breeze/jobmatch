import type { ReactNode } from 'react';
import { redirect } from 'next/navigation';
import Link from 'next/link';

import { Alert } from '@/components/ui';
import { JobPicker } from '@/components/studio/JobPicker';
import { interviewJobs } from '@/lib/studio/picker-jobs';
import { withSelected } from '@/lib/studio/picker-order';
import type { StudioPickerJob } from '@/lib/types';
import { createClient } from '@/lib/supabase/server';
import { entitlementStatus } from '@/lib/entitlements/status';
import { isVoiceEnabled } from '@/lib/voice';
import { TrackView } from '@/lib/analytics/TrackView';
import { pageTimer } from '@/lib/timing';
import { CoachClient } from './CoachClient';

// The end-of-session scoring pass runs on Sonnet and can take longer than the
// platform default; raise the ceiling for every Server Action on this route.
export const maxDuration = 60;

interface PageProps {
  searchParams: Promise<{ job_id?: string; application_id?: string; practice?: string }>;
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
  const {
    job_id: requestedJobId,
    application_id: requestedApplicationId,
    practice,
  } = await searchParams;

  const timer = pageTimer('coach');
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect('/login');
  timer.step('auth');

  // A link names the interview (Home, a tracker card) or general practice;
  // otherwise the soonest interview is chosen, and with none in the queue,
  // general practice, so the page always opens ready to practice.
  const interviews = await interviewJobs(supabase, user.id);
  timer.step('picker');
  const first = interviews.jobs[0] ?? null;
  const general = practice === 'general' || (!requestedJobId && !first);
  const jobId = general ? null : (requestedJobId ?? first?.jobId ?? null);
  const applicationId = general
    ? null
    : requestedJobId
      ? (requestedApplicationId ?? null)
      : (first?.applicationId ?? null);

  const pickerFor = (selected: StudioPickerJob | null) => (
    <JobPicker
      heading="Pick an interview to practice for"
      jobs={withSelected(interviews.jobs, selected)}
      selectedJobId={jobId}
      selectedApplicationId={applicationId}
      basePath="/studio/coach"
      emptyText="No interviews in your queue yet."
      leading={{
        title: 'General practice',
        subtitle: 'No specific job',
        href: '/studio/coach?practice=general',
        selected: general,
      }}
    />
  );
  const withPicker = (selected: StudioPickerJob | null, body: ReactNode) => (
    <div className="space-y-6">
      {interviews.error ? <Alert tone="error">{interviews.error}</Alert> : null}
      {pickerFor(selected)}
      {body}
    </div>
  );

  if (!jobId) {
    const body = await generalPractice(supabase, user.id);
    timer.step('general');
    timer.done({ jobs: interviews.jobs.length });
    return withPicker(null, body);
  }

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
  timer.step('job');
  timer.done({ jobs: interviews.jobs.length });

  if (!jobRow.data) {
    return withPicker(
      null,
      <EmptyState
        title="Job not found"
        body="This job may have been removed. Pick another above."
        href="/feed"
        cta="Back to feed"
      />,
    );
  }
  const job = jobRow.data;
  const selected: StudioPickerJob = { jobId, title: job.title, company: job.company, applicationId };
  if (!resumeRow.data) {
    return withPicker(
      selected,
      <EmptyState
        title="No resume on file"
        body="Upload a resume in Settings → Resume before practicing."
        href="/settings/resume"
        cta="Go to settings"
      />,
    );
  }
  if (resumeRow.data.parse_status !== 'parsed') {
    return withPicker(
      selected,
      <EmptyState
        title={resumeRow.data.parse_status === 'pending' ? 'Reading your resume' : 'Resume not readable'}
        body={
          resumeRow.data.parse_status === 'pending'
            ? 'We are still reading your uploaded resume. Try again in a moment.'
            : 'We could not read your resume. Re-upload it in Settings → Resume.'
        }
        href="/settings/resume"
        cta="Go to settings"
      />,
    );
  }

  return withPicker(
    selected,
    <>
      <TrackView event="studio_viewed" props={{ tool: 'interview_coach' }} />
      <CoachClient
        // Keyed so picking another interview starts the coach fresh.
        key={`${jobId}:${applicationId ?? ''}`}
        job={{
          jobId,
          applicationId,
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
    </>,
  );
}

/**
 * General practice: the coach with no job behind it. Needs only a readable
 * resume; the questions come from it and from what most interviews ask.
 */
async function generalPractice(
  supabase: Awaited<ReturnType<typeof createClient>>,
  userId: string,
): Promise<ReactNode> {
  const [resumeRow, status, drillStatus, priorCount] = await Promise.all([
    supabase
      .from('resumes')
      .select('parse_status')
      .eq('user_id', userId)
      .eq('is_active', true)
      .maybeSingle(),
    entitlementStatus(supabase, userId, 'coach_sessions'),
    entitlementStatus(supabase, userId, 'coach_drill'),
    supabase
      .from('coach_sessions')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', userId)
      .is('job_id', null),
  ]);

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

  return (
    <>
      <TrackView event="studio_viewed" props={{ tool: 'interview_coach' }} />
      <CoachClient
        key="general"
        job={null}
        status={status}
        drillRemaining={drillStatus.remaining}
        priorSessionCount={priorCount.count ?? 0}
        voiceEnabled={isVoiceEnabled()}
      />
    </>
  );
}
