import { redirect } from 'next/navigation';
import Link from 'next/link';

import { createClient } from '@/lib/supabase/server';
import { TailorClient } from './TailorClient';

interface PageProps {
  searchParams: Promise<{ job_id?: string }>;
}

export default async function ResumeBuilderPage({ searchParams }: PageProps) {
  const { job_id: jobId } = await searchParams;

  // No job selected — show a prompt to pick one from the feed
  if (!jobId) {
    return (
      <div className="flex flex-col items-center justify-center gap-4 py-24 text-center">
        <p className="text-lg font-semibold text-foreground">No job selected</p>
        <p className="max-w-xs text-sm text-muted">
          Open a job from your feed and click <strong>Tailor resume</strong> to get started.
        </p>
        <Link
          href="/feed"
          className="rounded-md bg-accent px-4 py-2 text-sm font-semibold text-accent-fg hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
        >
          Go to feed
        </Link>
      </div>
    );
  }

  // Auth + data fetch
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect('/login');
  }

  // Parallel fetch: job details + user's match score for this job
  const [jobRow, matchRow, resumeRow] = await Promise.all([
    supabase
      .from('jobs')
      .select('title, company, location, synopsis')
      .eq('id', jobId)
      .maybeSingle(),

    supabase
      .from('job_matches')
      .select('score')
      .eq('user_id', user.id)
      .eq('job_id', jobId)
      .maybeSingle(),

    supabase
      .from('resumes')
      .select('id')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);

  // Job not found in DB
  if (!jobRow.data) {
    return (
      <div className="flex flex-col items-center justify-center gap-4 py-24 text-center">
        <p className="text-lg font-semibold text-foreground">Job not found</p>
        <p className="max-w-xs text-sm text-muted">
          This job may have been removed. Return to the feed to pick another.
        </p>
        <Link
          href="/feed"
          className="rounded-md bg-accent px-4 py-2 text-sm font-semibold text-accent-fg hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
        >
          Back to feed
        </Link>
      </div>
    );
  }

  // No resume uploaded yet
  if (!resumeRow.data) {
    return (
      <div className="flex flex-col items-center justify-center gap-4 py-24 text-center">
        <p className="text-lg font-semibold text-foreground">No resume on file</p>
        <p className="max-w-xs text-sm text-muted">
          Upload a resume in <strong>Settings → Resume</strong> before tailoring.
        </p>
        <Link
          href="/settings"
          className="rounded-md bg-accent px-4 py-2 text-sm font-semibold text-accent-fg hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
        >
          Go to settings
        </Link>
      </div>
    );
  }

  const job = jobRow.data;

  return (
    <TailorClient
      job={{
        jobId,
        title:    job.title,
        company:  job.company,
        location: job.location ?? null,
        score:    matchRow.data?.score ?? null,
        synopsis: job.synopsis ?? null,
      }}
    />
  );
}
