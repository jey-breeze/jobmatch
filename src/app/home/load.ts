import 'server-only';

import { createClient } from '@/lib/supabase/server';
import { getLocalToday, getUserTimeZone, localDate } from '@/lib/timezone';
import { daysBetweenDates } from '@/lib/dates';
import {
  QUEUE_SIZE,
  PREVIEW_ROWS,
  lifecycleFor,
  showToolkit,
  sortNeedsYou,
  type Lifecycle,
  type NeedsYouItem,
} from './home-data';
import { selectAll } from '@/lib/supabase/pages';
import { pageTimer } from '@/lib/timing';
import { hiddenByPlace, jobPlaceFit, placePrefs } from '@/lib/location/feed-places';
import { dreamCompanyIds, loadDreamCompanies } from '@/lib/dream-companies-db';
import { dreamFirst, newAtDreamCompanies } from '@/lib/dream-companies';

/** From this many days after onboarding, Home suggests adding dream companies until there's one. */
const DREAM_NUDGE_AFTER_DAYS = 3;

/**
 * Everything home renders, in one server-side load.
 *
 * All of it is queryable today with no schema change. The queries enter through
 * `job_feed`/`job_matches`, which are per-user and hold hundreds of rows — not
 * the 71k `jobs` table — so the aggregates are milliseconds. Columns are
 * selected explicitly: `select *` on `job_feed` pulls `description` and
 * `signals` and shipped megabytes per navigation the last time it was done.
 */

export interface QueueRole {
  jobId: string;
  title: string;
  company: string;
  score: number;
}

export interface HomeData {
  lifecycle: Lifecycle;
  /** Show "Your toolkit" (see showToolkit). */
  showToolkit: boolean;
  greeting: string;
  today: string;
  needsYou: NeedsYouItem[];
  queue: QueueRole[];
  queueCount: number;
  lowestQueuedScore: number | null;
  /** The best score in the whole queue, for the headline. Not always the first row: dream companies lead. */
  topQueuedScore: number | null;
  reviewedTotal: number;
  activeDates: Set<string>;
  counts: { saved: number; applied: number; interviews: number; reviewed: number };
  /** A resume Weavio could read. Without one, Home asks for it (AddResumeCard). */
  hasResume: boolean;
  /** New roles at dream companies (docs/DREAM-COMPANIES-PLAN.md): the first few, and how many. */
  dreamNew: QueueRole[];
  dreamNewCount: number;
  /** No dream companies yet, a few days in: suggest adding some. */
  showDreamNudge: boolean;
  /** Loading the dream companies failed; Home says so and carries on without them. */
  dreamError: string | null;
  /** No browser has the extension connected, so Home may suggest it (HomeNudges). */
  extensionConnected: boolean;
  /** Some dream company has a board Weavio fetches, so a visit may refresh it. */
  hasDreamBoards: boolean;
  /** For work Home schedules after the page is sent. */
  userId: string;
}

/** Whole days between an ISO timestamp and a local calendar date. */
function daysSince(iso: string, today: string): number {
  const then = new Date(iso);
  if (Number.isNaN(then.getTime())) return 0;
  const thenDay = Date.UTC(then.getUTCFullYear(), then.getUTCMonth(), then.getUTCDate());
  const [y, m, d] = today.split('-').map(Number);
  return Math.max(0, Math.round((Date.UTC(y, m - 1, d) - thenDay) / 86_400_000));
}

export async function loadHome(): Promise<HomeData | null> {
  const timer = pageTimer('home');
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;
  timer.step('auth');

  const today = await getLocalToday();
  const timeZone = await getUserTimeZone();

  const [
    { data: profile },
    { data: feedRows },
    { data: decisions },
    { data: apps },
    { data: contacts },
    { data: resumes },
    dreamLoad,
    { count: extensionTokens },
  ] = await Promise.all([
    supabase
      .from('profiles')
      .select('full_name, email, onboarding_completed_at, locations, remote_modes')
      .eq('id', user.id)
      .maybeSingle(),
    // Every page of both: PostgREST stops at 1,000 rows without saying so,
    // which cut the lowest-scoring roles out of the counts and title lookups,
    // and days out of the streak.
    selectAll((from, to) =>
      supabase
        .from('job_feed')
        .select('job_id, title, company, score, status, location, remote_mode, company_id, first_seen_at')
        .eq('user_id', user.id)
        .order('score', { ascending: false })
        .order('job_id', { ascending: true })
        .range(from, to),
    ),
    selectAll((from, to) =>
      supabase
        .from('decisions')
        .select('id, created_at')
        .eq('user_id', user.id)
        // Taking a save or apply back isn't reviewing a job.
        .neq('action', 'clear')
        .order('id', { ascending: true })
        .range(from, to),
    ),
    supabase
      .from('applications')
      .select('id, job_id, stage, next_action_date, next_action_note')
      .eq('user_id', user.id),
    supabase
      .from('contacts')
      .select('id, name, company, follow_up_date')
      .eq('user_id', user.id)
      .not('follow_up_date', 'is', null),
    supabase
      .from('resumes')
      .select('id')
      .eq('user_id', user.id)
      .eq('is_active', true)
      .eq('parse_status', 'parsed')
      .limit(1),
    loadDreamCompanies(supabase).then(
      (list) => ({ list, error: null }),
      (e: unknown) => ({ list: [], error: e instanceof Error ? e.message : String(e) }),
    ),
    // Any browser connected to the extension. A failed count reads as none,
    // which at worst shows the suggestion to someone who has it.
    supabase
      .from('extension_tokens')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', user.id)
      .is('revoked_at', null),
  ]);
  timer.step('queries');
  const dreamIds = dreamCompanyIds(dreamLoad.list);

  const rows = feedRows ?? [];
  // The queue is the top of the feed's inbox, so it hides the same jobs:
  // those somewhere the user didn't choose (see src/lib/location/feed-places.ts).
  const prefs = placePrefs(profile?.locations, profile?.remote_modes);
  const pending = rows.filter(
    (r) =>
      r.status === 'pending' &&
      !hiddenByPlace(r.status, jobPlaceFit({ location: r.location, remote_mode: r.remote_mode }, prefs), false),
  );
  // Same order as the feed's Best match: dream companies that fit go first.
  const ranked = dreamFirst(
    pending.map((r) => ({ ...r, score: r.score ?? 0 })),
    dreamIds,
  );
  const queue: QueueRole[] = [];
  for (const r of ranked.slice(0, QUEUE_SIZE)) {
    // `job_feed` is a view, so its columns type as nullable. A row missing any
    // of these cannot be rendered or linked, and dropping it is better than
    // printing "null" into the preview.
    if (!r.job_id || !r.title || !r.company || r.score === null) continue;
    queue.push({ jobId: r.job_id, title: r.title, company: r.company, score: r.score });
  }

  // Which days the user reviewed anything, in their own calendar — the streak
  // is about their days, not UTC's.
  const activeDates = new Set(
    (decisions ?? []).map((d) => localDate(new Date(d.created_at), timeZone)),
  );

  const applications = apps ?? [];
  const needsYou: NeedsYouItem[] = [];

  // Reminders the user set on an application.
  for (const a of applications) {
    if (!a.next_action_date || !a.next_action_note?.trim()) continue;
    const overdueBy = daysBetweenDates(a.next_action_date, today);
    if (overdueBy < 0) continue; // not due yet
    needsYou.push({
      id: `app-${a.id}`,
      kind: 'follow_up',
      title: a.next_action_note.trim(),
      detail: `${a.stage} · due ${overdueBy === 0 ? 'today' : `${overdueBy}d ago`}`,
      ageDays: overdueBy,
      overdue: overdueBy > 0,
      href: '/tracker',
      actionLabel: 'Open',
    });
  }

  // An offer is the one stage that always needs a reply.
  for (const a of applications.filter((x) => x.stage === 'offer')) {
    needsYou.push({
      id: `offer-${a.id}`,
      kind: 'offer',
      title: 'An offer is waiting on you',
      detail: 'Respond or record the outcome',
      ageDays: 0,
      overdue: false,
      href: '/tracker',
      actionLabel: 'Open',
    });
  }

  // Interviews with no practice yet. The coach is keyed to the same match gap
  // the decision card scores, so the run before the interview is the point.
  // Sorted by next_action_date ascending (nulls last) so the soonest interview
  // leads; each carries ageDays 0 so sortNeedsYou keeps that order.
  const interviewApps = applications.filter((a) => a.stage === 'interview' && a.job_id);
  if (interviewApps.length > 0) {
    const { data: coachRows } = await supabase
      .from('coach_sessions')
      .select('application_id')
      .eq('user_id', user.id)
      .in(
        'application_id',
        interviewApps.map((a) => a.id),
      );
    timer.step('coach');
    const practiced = new Set((coachRows ?? []).flatMap((r) => (r.application_id ? [r.application_id] : [])));
    const jobByJobId = new Map(
      rows.flatMap((r) => (r.job_id ? [[r.job_id, { title: r.title, company: r.company }] as const] : [])),
    );
    const needPractice = interviewApps
      .filter((a) => !practiced.has(a.id))
      .sort((x, y) => (x.next_action_date ?? '9999').localeCompare(y.next_action_date ?? '9999'));
    for (const a of needPractice) {
      const job = a.job_id ? jobByJobId.get(a.job_id) : null;
      needsYou.push({
        id: `practice-${a.id}`,
        kind: 'practice_before_interview',
        title: 'Practice before your interview',
        detail: job?.company ? `${job.company} · run a coached session first` : 'Run a coached session first',
        ageDays: 0,
        overdue: false,
        href: `/studio/coach?job_id=${a.job_id}&application_id=${a.id}`,
        actionLabel: 'Practice',
      });
    }
  }

  // Contact follow-ups. Merged into the same list on purpose — a date is a
  // date, whichever table it came from.
  for (const c of contacts ?? []) {
    const overdueBy = daysBetweenDates(c.follow_up_date as string, today);
    if (overdueBy < 0) continue;
    needsYou.push({
      id: `contact-${c.id}`,
      kind: 'contact',
      title: `Reconnect with ${c.name}`,
      detail: c.company ? `${c.company} · follow-up due` : 'Follow-up due',
      ageDays: overdueBy,
      overdue: overdueBy > 0,
      href: '/network',
      actionLabel: 'Open',
    });
  }

  // Saved roles whose posting has since closed. `job_feed` keeps a closed job
  // visible once the user has decided on it, which is exactly this.
  const decidedJobIds = rows.filter((r) => r.status === 'save');
  if (decidedJobIds.length > 0) {
    const { data: closed } = await supabase
      .from('jobs')
      .select('id, title, company, last_seen_at')
      .in('id', decidedJobIds.flatMap((r) => (r.job_id ? [r.job_id] : [])))
      .eq('is_open', false);
    timer.step('closed');
    for (const j of closed ?? []) {
      needsYou.push({
        id: `closed-${j.id}`,
        kind: 'closed',
        title: 'A saved role closed',
        detail: `${j.title} · ${j.company} · no longer accepting applicants`,
        // `last_seen_at` is when a source last listed it — the closest thing
        // to when it closed. Null falls back to 0 rather than guessing.
        ageDays: j.last_seen_at ? daysSince(j.last_seen_at, today) : 0,
        overdue: false,
        href: '/feed',
        actionLabel: 'Review',
      });
    }
  }

  const reviewedTotal = (decisions ?? []).length;
  const name = profile?.full_name?.trim().split(/\s+/)[0] ?? null;
  timer.done({ rows: rows.length, decisions: reviewedTotal });

  const lifecycle = lifecycleFor(reviewedTotal, applications.length);
  const onboarded = profile?.onboarding_completed_at ?? null;

  // New roles at dream companies: undecided, worth a look, from the last week.
  const dreamNew = newAtDreamCompanies(
    rows.flatMap((r) =>
      r.job_id && r.title && r.company && r.score !== null && r.first_seen_at
        ? [{ ...r, job_id: r.job_id, title: r.title, company: r.company, score: r.score, first_seen_at: r.first_seen_at }]
        : [],
    ),
    dreamIds,
    Date.now(),
  );

  return {
    lifecycle,
    showToolkit: showToolkit(lifecycle, onboarded ? daysSince(onboarded, today) : null),
    greeting: name ? `Welcome, ${name}.` : 'Welcome.',
    today,
    needsYou: sortNeedsYou(needsYou),
    queue: queue.slice(0, PREVIEW_ROWS),
    queueCount: queue.length,
    // Dream companies can lead the queue, so the ends are found, not assumed.
    lowestQueuedScore: queue.length > 0 ? Math.min(...queue.map((r) => r.score)) : null,
    topQueuedScore: queue.length > 0 ? Math.max(...queue.map((r) => r.score)) : null,
    reviewedTotal,
    activeDates,
    counts: {
      saved: rows.filter((r) => r.status === 'save').length,
      applied: rows.filter((r) => r.status === 'applied').length,
      interviews: applications.filter((a) => a.stage === 'interview').length,
      reviewed: reviewedTotal,
    },
    hasResume: (resumes ?? []).length > 0,
    dreamNew: dreamNew
      .slice(0, PREVIEW_ROWS)
      .map((r) => ({ jobId: r.job_id, title: r.title, company: r.company, score: r.score })),
    dreamNewCount: dreamNew.length,
    showDreamNudge:
      !dreamLoad.error &&
      dreamLoad.list.length === 0 &&
      onboarded !== null &&
      daysSince(onboarded, today) >= DREAM_NUDGE_AFTER_DAYS,
    dreamError: dreamLoad.error,
    extensionConnected: (extensionTokens ?? 0) > 0,
    hasDreamBoards: dreamLoad.list.some((d) => d.hasBoard),
    userId: user.id,
  };
}
