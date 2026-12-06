import { redirect } from 'next/navigation';
import Link from 'next/link';

import { Alert } from '@/components/ui';
import { JobPicker } from '@/components/studio/JobPicker';
import { createClient } from '@/lib/supabase/server';
import { savedJobsToTailor } from '@/lib/studio/picker-jobs';
import { withSelected } from '@/lib/studio/picker-order';
import { pageTimer } from '@/lib/timing';
import { TailorClient } from './TailorClient';

interface PageProps {
  searchParams: Promise<{ job_id?: string }>;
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
    <div className="flex flex-col items-center justify-center gap-4 py-16 text-center">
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

export default async function ResumeBuilderPage({ searchParams }: PageProps) {
  const { job_id: requestedJobId } = await searchParams;

  const timer = pageTimer('tailor');
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect('/login');
  }
  timer.step('auth');

  // The picker's jobs and the active resume, in parallel.
  const [saved, resumeRow] = await Promise.all([
    savedJobsToTailor(supabase, user.id),
    // The active resume, matching how the feed and scorer select it.
    supabase
      .from('resumes')
      .select('parse_status')
      .eq('user_id', user.id)
      .eq('is_active', true)
      .maybeSingle(),
  ]);
  timer.step('picker');

  // A link names the job (the extension, a bookmark); otherwise the most
  // recently saved one is chosen, so the page opens ready to tailor.
  const jobId = requestedJobId ?? saved.jobs[0]?.jobId ?? null;

  const [jobRow, matchRow] = jobId
    ? await Promise.all([
        supabase.from('jobs').select('title, company, location, synopsis').eq('id', jobId).maybeSingle(),
        supabase
          .from('job_matches')
          .select('score')
          .eq('user_id', user.id)
          .eq('job_id', jobId)
          .maybeSingle(),
      ])
    : [null, null];
  timer.step('job');
  timer.done({ jobs: saved.jobs.length });

  const job = jobRow?.data ?? null;
  const pickerJobs = withSelected(
    saved.jobs,
    jobId && job ? { jobId, title: job.title, company: job.company, applicationId: null } : null,
  );

  const picker = (
    <JobPicker
      heading="Pick a job to tailor for"
      jobs={pickerJobs}
      selectedJobId={jobId}
      basePath="/studio/resume"
      emptyText="Nothing saved yet."
    />
  );

  const body = (() => {
    if (!jobId) return null;
    if (!job) {
      return (
        <EmptyState
          title="Job not found"
          body="This job may have been removed. Pick another above."
          href="/feed"
          cta="Back to feed"
        />
      );
    }
    if (!resumeRow.data) {
      return (
        <EmptyState
          title="No resume on file"
          body="Upload a resume in Settings → Resume before tailoring."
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
      <TailorClient
        // Keyed so picking another job starts the tailor fresh.
        key={jobId}
        job={{
          jobId,
          title: job.title,
          company: job.company,
          location: job.location ?? null,
          score: matchRow?.data?.score ?? null,
          synopsis: job.synopsis ?? null,
        }}
      />
    );
  })();

  return (
    <div className="space-y-6">
      {saved.error ? <Alert tone="error">{saved.error}</Alert> : null}
      {picker}
      {body}
    </div>
  );
}
