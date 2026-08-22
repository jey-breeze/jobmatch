import 'server-only';

import { createClient } from '@/lib/supabase/server';
import { getLocalToday, getUserTimeZone, localDate } from '@/lib/timezone';
import { QUEUE_SIZE, PREVIEW_ROWS, lifecycleFor, sortNeedsYou, type Lifecycle, type NeedsYouItem } from './home-data';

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
  greeting: string;
  today: string;
  needsYou: NeedsYouItem[];
  queue: QueueRole[];
  queueCount: number;
  lowestQueuedScore: number | null;
  reviewedTotal: number;
  activeDates: Set<string>;
  counts: { saved: number; applied: number; interviews: number; reviewed: number };
}

/** Whole days between an ISO timestamp and a local calendar date. */
function daysSince(iso: string, today: string): number {
  const then = new Date(iso);
  if (Number.isNaN(then.getTime())) return 0;
  const thenDay = Date.UTC(then.getUTCFullYear(), then.getUTCMonth(), then.getUTCDate());
  const [y, m, d] = today.split('-').map(Number);
  return Math.max(0, Math.round((Date.UTC(y, m - 1, d) - thenDay) / 86_400_000));
}

function daysBetweenDates(from: string, to: string): number {
  const [fy, fm, fd] = from.split('-').map(Number);
  const [ty, tm, td] = to.split('-').map(Number);
  return Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / 86_400_000);
}

export async function loadHome(): Promise<HomeData | null> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;

  const today = await getLocalToday();
  const timeZone = await getUserTimeZone();

  const [
    { data: profile },
    { data: feedRows },
    { data: decisions },
    { data: apps },
    { data: contacts },
  ] = await Promise.all([
    supabase.from('profiles').select('full_name, email').eq('id', user.id).maybeSingle(),
    supabase
      .from('job_feed')
      .select('job_id, title, company, score, status')
      .eq('user_id', user.id)
      .order('score', { ascending: false }),
    supabase.from('decisions').select('action, created_at').eq('user_id', user.id),
    supabase
      .from('applications')
      .select('id, job_id, stage, next_action_date, next_action_note')
      .eq('user_id', user.id),
    supabase
      .from('contacts')
      .select('id, name, company, follow_up_date')
      .eq('user_id', user.id)
      .not('follow_up_date', 'is', null),
  ]);

  const rows = feedRows ?? [];
  const pending = rows.filter((r) => r.status === 'pending');
  const queue: QueueRole[] = [];
  for (const r of pending.slice(0, QUEUE_SIZE)) {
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

  // Saved or approved roles whose posting has since closed. `job_feed` keeps a
  // closed job visible once the user has decided on it, which is exactly this.
  const decidedJobIds = rows.filter((r) => r.status === 'save' || r.status === 'approve');
  if (decidedJobIds.length > 0) {
    const { data: closed } = await supabase
      .from('jobs')
      .select('id, title, company, last_seen_at')
      .in('id', decidedJobIds.flatMap((r) => (r.job_id ? [r.job_id] : [])))
      .eq('is_open', false);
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

  return {
    lifecycle: lifecycleFor(reviewedTotal, applications.length),
    greeting: name ? `Welcome, ${name}.` : 'Welcome.',
    today,
    needsYou: sortNeedsYou(needsYou),
    queue: queue.slice(0, PREVIEW_ROWS),
    queueCount: queue.length,
    lowestQueuedScore: queue.length > 0 ? queue[queue.length - 1].score : null,
    reviewedTotal,
    activeDates,
    counts: {
      saved: rows.filter((r) => r.status === 'save').length,
      applied: rows.filter((r) => r.status === 'applied').length,
      interviews: applications.filter((a) => a.stage === 'interview').length,
      reviewed: reviewedTotal,
    },
  };
}
