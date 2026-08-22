/**
 * Ageing and band state for tracker cards. Pure — no I/O, no JSX.
 *
 * The board is a set of ageing timers: "how old is this, and what happens
 * next". Both numbers are derived here so there is one definition of them, and
 * so the rules can be tested without a database.
 */

import type { ApplicationStage } from '@/lib/types';

/** Days at which the age colour escalates. Colour only — never the wording. */
export const AGE_WARNING_DAYS = 5;
export const AGE_DANGER_DAYS = 10;

export type AgeTone = 'neutral' | 'warning' | 'danger';

/** A stage transition, newest-first as the read path returns them. */
export interface StageEvent {
  to_stage: ApplicationStage;
  changed_at: string;
}

/**
 * When the card entered the stage it is in now.
 *
 * Returns null when nothing records it, which is a real state rather than an
 * edge case: cards that moved before the event log existed have no entry for
 * their current stage, and the backfill deliberately did not invent one from
 * `updated_at` — every existing card was bulk-touched inside one 40-second
 * window, so that column records a batch job, not a stage change.
 *
 * Callers must render nothing rather than substituting the card's age.
 */
export function stageEnteredAt(
  events: StageEvent[],
  currentStage: ApplicationStage,
): string | null {
  let newest: string | null = null;
  for (const e of events) {
    if (e.to_stage !== currentStage) continue;
    if (newest === null || e.changed_at > newest) newest = e.changed_at;
  }
  return newest;
}

/**
 * Whole days elapsed, floored, in the user's local calendar.
 *
 * Calendar days, not 24-hour blocks: a card moved at 23:00 last night reads as
 * "1d" this morning, which is what the user means by a day. Both sides are
 * reduced to a local YYYY-MM-DD first, so the answer does not shift with the
 * time of day.
 */
export function daysBetween(fromIso: string, todayLocal: string): number {
  const from = new Date(fromIso);
  if (Number.isNaN(from.getTime())) return 0;
  const fromDay = Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate());
  const [y, m, d] = todayLocal.split('-').map(Number);
  if (!y || !m || !d) return 0;
  return Math.max(0, Math.round((Date.UTC(y, m - 1, d) - fromDay) / 86_400_000));
}

/** Relative age, always short and fixed-width: `2d`, `16d`. Never a date. */
export function formatAge(days: number): string {
  return `${days}d`;
}

export function ageTone(days: number): AgeTone {
  if (days >= AGE_DANGER_DAYS) return 'danger';
  if (days >= AGE_WARNING_DAYS) return 'warning';
  return 'neutral';
}

// ------------------------------------------------------------------- band

export type BandState = 'scheduled' | 'overdue' | 'confirmed' | 'none';

export interface BandInput {
  stage: ApplicationStage;
  nextActionNote: string | null;
  nextActionDate: string | null;
  /** Local calendar date, from `getLocalToday()`. */
  today: string;
}

export interface Band {
  state: BandState;
  /** Generated, never authored per row. */
  text: string;
  /** Days past due, for the overdue wording. */
  overdueBy: number;
}

/**
 * The footer band.
 *
 * `confirmed` is deliberately absent. The handoff defines it as "a booked
 * event that has been acknowledged", and nothing in the schema models either
 * an event or an acknowledgement — there is no field that could distinguish it
 * from `scheduled`. Returning it would mean guessing, so the state exists in
 * the type (the design's four states are real, and the UI should be able to
 * render it) but is never produced until there is something to produce it from.
 *
 * TODO(data): emit `confirmed` once next actions become entities with a type
 * and an acknowledged flag.
 */
export function bandFor({ stage, nextActionNote, nextActionDate, today }: BandInput): Band {
  // A finished role has nothing pending, whatever is still written on it.
  if (stage === 'closed') {
    return { state: 'none', text: 'No action needed', overdueBy: 0 };
  }

  const action = nextActionNote?.trim();
  if (!action || !nextActionDate) {
    return { state: 'scheduled', text: 'No next action set', overdueBy: 0 };
  }

  if (nextActionDate < today) {
    // String compare is safe and intended: both sides are YYYY-MM-DD in the
    // user's own calendar, so this never drifts with timezone or time of day.
    const overdueBy = daysBetween(`${nextActionDate}T00:00:00Z`, today);
    return { state: 'overdue', text: `${action} — ${overdueBy}d overdue`, overdueBy };
  }

  return { state: 'scheduled', text: `${action} ${formatDueDate(nextActionDate, today)}`, overdueBy: 0 };
}

/**
 * Due date for the scheduled band — the one place a date is allowed, because
 * it is the variable-length string on its own row rather than a partner to
 * one. "today" and "tomorrow" beat a date the reader has to compare.
 */
function formatDueDate(dueDate: string, today: string): string {
  const days = daysBetween(`${today}T00:00:00Z`, dueDate);
  if (days === 0) return 'today';
  if (days === 1) return 'tomorrow';

  const [y, m, d] = dueDate.split('-').map(Number);
  return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })
    .format(new Date(Date.UTC(y, m - 1, d)));
}
