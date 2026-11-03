import { redirect } from 'next/navigation';
import Link from 'next/link';

import { Alert } from '@/components/ui';
import { JobPicker } from '@/components/studio/JobPicker';
import { createClient } from '@/lib/supabase/server';
import { savedJobsToTailor } from '@/lib/studio/picker-jobs';
import { withSelected } from '@/lib/studio/picker-order';
import { pageTimer } from '@/lib/timing';
import { CoverLetterClient } from '../resume/TailorClient';
import { SAVED_LETTERS_SHOWN, savedLettersFrom } from './saved-letters';

/**
 * The Cover Letter Builder.
 *
 * This was a "coming soon" placeholder while the working builder sat as a
 * second tab inside Resume Builder, so the sidebar sent people to a dead end.
 * It now mirrors Resume Builder: pick a saved job, write letters for it, and
 * the letters already written for that job open first.
 */

interface PageProps {
  searchParams: Promise<{ job_id?: string }>;
}

function EmptyState({ title, body, href, cta }: { title: string; body: string; href: string; cta: string }) {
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

export default async function CoverLetterBuilderPage({ searchParams }: PageProps) {
  const { job_id: requestedJobId } = await searchParams;

  const timer = pageTimer('cover_letter');
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect('/login?next=/studio/cover-letter');
  }
  timer.step('auth');

  const [saved, resumeRow] = await Promise.all([
    savedJobsToTailor(supabase, user.id),
    // The active résumé, the one the letters are written from.
    supabase
      .from('resumes')
      .select('parse_status')
      .eq('user_id', user.id)
      .eq('is_active', true)
      .maybeSingle(),
  ]);
  timer.step('picker');

  // A link names the job; otherwise the most recently saved one.
  const jobId = requestedJobId ?? saved.jobs[0]?.jobId ?? null;

  const [jobRow, matchRow, lettersRow] = jobId
    ? await Promise.all([
        supabase.from('jobs').select('title, company, location, synopsis').eq('id', jobId).maybeSingle(),
        supabase.from('job_matches').select('score').eq('user_id', user.id).eq('job_id', jobId).maybeSingle(),
        // Scoped by user as well as RLS. A few extra rows in case one is malformed.
        supabase
          .from('documents')
          .select('id, created_at, content')
          .eq('user_id', user.id)
          .eq('job_id', jobId)
          .eq('kind', 'cover_letter')
          .order('created_at', { ascending: false })
          .limit(SAVED_LETTERS_SHOWN + 2),
      ])
    : [null, null, null];
  timer.step('job');
  timer.done({ jobs: saved.jobs.length });

  const job = jobRow?.data ?? null;
  // A failed read of past letters isn't worth blocking the page: say so, and
  // the builder still writes new ones.
  const lettersError = lettersRow?.error ? 'Your saved cover letters could not be loaded. New ones still work.' : null;
  if (lettersRow?.error) console.error(`[cover-letter] saved letters read failed: ${lettersRow.error.message}`);
  const savedLetters = savedLettersFrom(lettersRow?.data ?? []);

  const pickerJobs = withSelected(
    saved.jobs,
    jobId && job ? { jobId, title: job.title, company: job.company, applicationId: null } : null,
  );

  const picker = (
    <JobPicker
      heading="Pick a job to write a cover letter for"
      jobs={pickerJobs}
      selectedJobId={jobId}
      basePath="/studio/cover-letter"
      emptyText="Nothing saved yet."
    />
  );

  const body = (() => {
    if (!jobId) {
      return (
        <EmptyState
          title="Save a job first"
          body="Cover letters are written for one job at a time. Save a job from your feed, then come back."
          href="/feed"
          cta="Go to feed"
        />
      );
    }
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
          body="Upload a resume in Settings → Resume before writing a cover letter."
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
      <CoverLetterClient
        // Keyed so picking another job starts fresh, with that job's letters.
        key={jobId}
        job={{
          jobId,
          title: job.title,
          company: job.company,
          location: job.location ?? null,
          score: matchRow?.data?.score ?? null,
          synopsis: job.synopsis ?? null,
        }}
        saved={savedLetters}
      />
    );
  })();

  return (
    <div className="space-y-6">
      {saved.error ? <Alert tone="error">{saved.error}</Alert> : null}
      {lettersError ? <Alert tone="error">{lettersError}</Alert> : null}
      {picker}
      {body}
    </div>
  );
}
