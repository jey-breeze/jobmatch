import { redirect } from 'next/navigation';
import { Alert } from '@/components/ui';
import { createClient } from '@/lib/supabase/server';
import type { ApplicationStage } from '@/lib/types';
import { getLocalToday } from '@/lib/timezone';
import { stageEnteredAt } from './ageing';
import {
  countDueActions,
  summarizeCoachSessions,
  type ApplicationCard,
  type CoachSessionSummary,
} from './board';
import type { SessionFeedback } from '@/lib/types';

/** Mean content score across a session's answers, or null when it was not scored. */
function meanContentScore(feedback: unknown): number | null {
  const answers = (feedback as SessionFeedback | null)?.answers;
  if (!Array.isArray(answers) || answers.length === 0) return null;
  const scores = answers
    .map((a) => a.contentScore)
    .filter((n): n is number => typeof n === 'number' && Number.isFinite(n));
  if (scores.length === 0) return null;
  return scores.reduce((sum, n) => sum + n, 0) / scores.length;
}
import { TrackerBoard } from './TrackerBoard';
import { TrackerAgenda } from './TrackerAgenda';
import { TrackerEmpty } from './TrackerEmpty';
import { TrackerTable } from './TrackerTable';
import { ViewToggle, type TrackerView } from './ViewToggle';
import { TrackView } from '@/lib/analytics/TrackView';
import { AddJobButton } from '@/components/AddJobButton';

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

  // Stage history for the ageing timers. One query for every card the user
  // has; RLS scopes it, and the index is ordered (user, application, newest)
  // so this is a range scan rather than a sort.
  const eventsByApplication = new Map<string, { to_stage: ApplicationStage; changed_at: string }[]>();
  if ((apps ?? []).length > 0) {
    const { data: events } = await supabase
      .from('application_events')
      .select('application_id, to_stage, changed_at')
      .eq('user_id', user.id)
      .order('changed_at', { ascending: false });
    for (const e of events ?? []) {
      const list = eventsByApplication.get(e.application_id) ?? [];
      list.push({ to_stage: e.to_stage, changed_at: e.changed_at });
      eventsByApplication.set(e.application_id, list);
    }
  }

  // Coach readiness per application: one query over the user's sessions scoped
  // to these applications (RLS scopes it too). The mean content score of each
  // session is computed here from its feedback; board.ts reduces the set to the
  // card's readiness.
  const coachByApplication = new Map<string, CoachSessionSummary[]>();
  const appIds = (apps ?? []).map((a) => a.id);
  if (appIds.length > 0) {
    const { data: coachRows } = await supabase
      .from('coach_sessions')
      .select('application_id, created_at, completed_at, feedback')
      .eq('user_id', user.id)
      .in('application_id', appIds);
    for (const row of coachRows ?? []) {
      if (!row.application_id) continue;
      const list = coachByApplication.get(row.application_id) ?? [];
      list.push({
        createdAt: row.created_at,
        completedAt: row.completed_at,
        meanContentScore: meanContentScore(row.feedback),
      });
      coachByApplication.set(row.application_id, list);
    }
  }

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
      stageEnteredAt: stageEnteredAt(eventsByApplication.get(a.id) ?? [], a.stage),
      coach: summarizeCoachSessions(coachByApplication.get(a.id) ?? []),
    };
  });

  const today = await getLocalToday();
  const dueCount = countDueActions(cards, today);

  const countsByStage = cards.reduce<Record<string, number>>((acc, card) => {
    acc[card.stage] = (acc[card.stage] ?? 0) + 1;
    return acc;
  }, {});

  return (
    <div>
      <TrackView event="tracker_viewed" props={{ counts_by_stage: countsByStage }} />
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
        <div className="flex items-center gap-2">
          <AddJobButton after="refresh" />
          {cards.length > 0 ? <ViewToggle view={view} /> : null}
        </div>
      </div>
      <p className="mb-5 text-xs text-muted">
        Cards appear automatically when you save or apply to a job from your feed. Drag between
        columns to move them.
      </p>

      {view === 'table' ? (
        <TrackerTable cards={cards} today={today} />
      ) : (
        <>
          {/* Below 560px the board becomes an urgency-ordered agenda: five
              columns at that width is a horizontal scroll or five unreadable
              slivers, and neither answers "what have I let go quiet?". */}
          <div className="sm:hidden">
            <TrackerAgenda cards={cards} today={today} />
          </div>
          <div className="hidden sm:block">
            {/* The bubbles render even when empty, so the board's shape is
                visible before anything is in it. */}
            <TrackerBoard cards={cards} today={today} />
            {cards.length === 0 ? <TrackerEmpty /> : null}
          </div>
        </>
      )}
    </div>
  );
}
