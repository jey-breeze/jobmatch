import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Alert, cx } from '@/components/ui';
import { createClient } from '@/lib/supabase/server';
import { getLocalToday } from '@/lib/timezone';
import { countDueActions, type ApplicationCard } from './board';
import { TrackerBoard } from './TrackerBoard';
import { TrackerTable } from './TrackerTable';

type TrackerView = 'board' | 'table';

export default async function TrackerPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  // AppShell already gates; this narrows `user` for the queries below.
  if (!user) redirect('/login');

  const sp = await searchParams;
  const viewRaw = Array.isArray(sp.view) ? sp.view[0] : sp.view;
  const view: TrackerView = viewRaw === 'table' ? 'table' : 'board';

  const { data: apps, error } = await supabase
    .from('applications')
    .select('id, job_id, stage, next_action_date, next_action_note')
    .eq('user_id', user.id)
    .order('created_at', { ascending: false });

  if (error) {
    return <Alert tone="error">Failed to load your tracker: {error.message}</Alert>;
  }

  // Join job title/company/url and this user's match score in JS rather than via
  // a PostgREST embed — keeps the query typed against the hand-maintained db.ts.
  const jobIds = (apps ?? []).map((a) => a.job_id).filter((id): id is string => id !== null);

  const jobById = new Map<string, { title: string; company: string; url: string | null }>();
  const scoreByJob = new Map<string, number>();
  if (jobIds.length > 0) {
    const [{ data: jobs }, { data: matches }] = await Promise.all([
      supabase.from('jobs').select('id, title, company, url').in('id', jobIds),
      supabase.from('job_matches').select('job_id, score').eq('user_id', user.id).in('job_id', jobIds),
    ]);
    for (const j of jobs ?? []) jobById.set(j.id, { title: j.title, company: j.company, url: j.url });
    for (const m of matches ?? []) if (m.job_id) scoreByJob.set(m.job_id, m.score);
  }

  const cards: ApplicationCard[] = (apps ?? []).map((a) => {
    const job = a.job_id ? jobById.get(a.job_id) : null;
    return {
      id: a.id,
      jobId: a.job_id,
      title: job?.title ?? 'Untitled role',
      company: job?.company ?? 'Unknown company',
      url: job?.url ?? null,
      score: a.job_id ? (scoreByJob.get(a.job_id) ?? null) : null,
      stage: a.stage,
      nextActionDate: a.next_action_date,
      nextActionNote: a.next_action_note,
    };
  });

  const today = await getLocalToday();
  const dueCount = countDueActions(cards, today);

  return (
    <div>
      <div className="mb-1 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <h1 className="text-xl font-semibold">Tracker</h1>
          <span className="text-sm text-muted">
            {cards.length} {cards.length === 1 ? 'application' : 'applications'}
          </span>
          {dueCount > 0 ? (
            <span className="rounded-full bg-danger/10 px-2.5 py-0.5 text-xs font-semibold text-danger">
              {dueCount} action{dueCount === 1 ? '' : 's'} due
            </span>
          ) : null}
        </div>
        {cards.length > 0 ? <ViewToggle view={view} /> : null}
      </div>
      <p className="mb-5 text-xs text-muted">
        Cards appear automatically when you save or approve a job from your feed. Drag between
        columns to move them.
      </p>

      {cards.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border p-8 text-center">
          <h2 className="text-sm font-semibold">No applications yet</h2>
          <p className="mx-auto mt-1 max-w-sm text-sm text-muted">
            Save or approve a job from your feed and it lands here, ready to track through
            interviews and offers.
          </p>
        </div>
      ) : view === 'table' ? (
        <TrackerTable cards={cards} today={today} />
      ) : (
        <TrackerBoard cards={cards} today={today} />
      )}
    </div>
  );
}

function ViewToggle({ view }: { view: TrackerView }) {
  const tab = (key: TrackerView, label: string, href: string) => (
    <Link
      href={href}
      className={cx(
        'rounded-lg px-3 py-1 text-xs font-semibold transition',
        view === key
          ? 'bg-surface text-foreground shadow-[0_1px_2px_rgba(42,35,32,0.12)]'
          : 'text-muted hover:text-foreground',
      )}
    >
      {label}
    </Link>
  );
  return (
    <div className="flex gap-1 rounded-xl border border-border bg-background p-0.5">
      {tab('board', 'Board', '/tracker')}
      {tab('table', 'Table', '/tracker?view=table')}
    </div>
  );
}
