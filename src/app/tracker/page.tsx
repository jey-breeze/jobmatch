import { redirect } from 'next/navigation';
import { Alert, MatchBadge, cx } from '@/components/ui';
import { createClient } from '@/lib/supabase/server';
import { countDueActions, groupByStage, type ApplicationCard } from './board';
import { StageSelect } from './StageSelect';

export default async function TrackerPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  // AppShell already gates; this narrows `user` for the queries below.
  if (!user) redirect('/login');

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

  const today = new Date().toISOString().slice(0, 10);
  const columns = groupByStage(cards);
  const dueCount = countDueActions(cards, today);

  return (
    <div>
      <div className="mb-1 flex items-baseline gap-3">
        <h1 className="text-xl font-semibold">Tracker</h1>
        <span className="text-sm text-muted">
          {cards.length} {cards.length === 1 ? 'application' : 'applications'}
          {dueCount > 0 ? (
            <>
              {' · '}
              <span className="text-red-600">
                {dueCount} action{dueCount === 1 ? '' : 's'} due
              </span>
            </>
          ) : null}
        </span>
      </div>
      <p className="mb-5 text-xs text-muted">
        Cards appear automatically when you save or apply from your feed.
      </p>

      {cards.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border p-8 text-center">
          <h2 className="text-sm font-semibold">No applications yet</h2>
          <p className="mx-auto mt-1 max-w-sm text-sm text-muted">
            Save or apply to a job from your feed and it lands here, ready to track through
            interviews and offers.
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto pb-2">
          <div className="grid min-w-[760px] grid-cols-5 gap-3">
            {columns.map((col) => (
              <section key={col.stage}>
                <div className="mb-2 flex items-center justify-between px-1">
                  <span className="text-xs font-semibold text-muted">{col.label}</span>
                  <span className="text-xs text-muted/70">{col.cards.length}</span>
                </div>
                <div className="flex flex-col gap-2">
                  {col.cards.map((card) => (
                    <TrackerCard key={card.id} card={card} today={today} />
                  ))}
                </div>
              </section>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function TrackerCard({ card, today }: { card: ApplicationCard; today: string }) {
  const overdue = card.nextActionDate !== null && card.nextActionDate <= today;
  const closed = card.stage === 'closed';

  return (
    <div
      className={cx(
        'rounded-xl border border-border bg-surface p-2.5',
        closed && 'opacity-70',
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate text-xs font-medium" title={card.title}>
            {card.url ? (
              <a href={card.url} target="_blank" rel="noopener noreferrer" className="hover:underline">
                {card.title}
              </a>
            ) : (
              card.title
            )}
          </p>
          <p className="truncate text-xs text-muted">{card.company}</p>
        </div>
        {card.score !== null ? <MatchBadge score={card.score} /> : null}
      </div>

      {card.nextActionDate && !closed ? (
        <p className={cx('mt-2 text-xs', overdue ? 'text-red-600' : 'text-muted')}>
          {card.nextActionNote ? `${card.nextActionNote} · ` : ''}
          {formatActionDate(card.nextActionDate, today)}
        </p>
      ) : null}

      <div className="mt-2">
        <StageSelect id={card.id} stage={card.stage} />
      </div>
    </div>
  );
}

/** Short next-action label: "due today" when it's today or past, else "Mon D". */
function formatActionDate(iso: string, today: string): string {
  if (iso <= today) return 'due today';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' }).format(date);
}
