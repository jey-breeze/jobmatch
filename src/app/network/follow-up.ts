import type { Contact, ContactInteraction } from '@/lib/types';
import { daysBetweenDates } from '@/lib/dates';

/**
 * The follow-up chip's four states, computed from one date. No stored status:
 * the chip is derived at render so it can never disagree with the date.
 */
export type ChipState = 'overdue' | 'due' | 'upcoming' | 'none';

export interface ChipModel {
  state: ChipState;
  /** "Overdue 3d" / "Due today" / "Sep 2" / "" (none renders a button). */
  label: string;
}

/** Month-day label for an upcoming date. ISO date-only parses as UTC midnight,
 *  so format in UTC or a behind-UTC zone shows the day before. */
function monthDay(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(d);
}

export function followUpChip(followUpDate: string | null, today: string): ChipModel {
  if (!followUpDate) return { state: 'none', label: '' };
  if (followUpDate < today) {
    const days = daysBetweenDates(followUpDate, today);
    return { state: 'overdue', label: `Overdue ${days}d` };
  }
  if (followUpDate === today) return { state: 'due', label: 'Due today' };
  return { state: 'upcoming', label: monthDay(followUpDate) };
}

/**
 * The most recent touch, for the row's "last touch 12d ago" / "never".
 * Interactions arrive newest-first, so the head is the latest.
 */
export function lastTouchLabel(interactions: ContactInteraction[], today: string): string {
  const latest = interactions[0];
  if (!latest) return 'never';
  const days = daysBetweenDates(latest.occurred_on, today);
  if (days <= 0) return 'last touch today';
  return `last touch ${days}d ago`;
}

/**
 * Two groups with fixed sorts, matching the design's locked rule.
 *
 * Follow up = overdue + due today, most overdue first (earliest date first).
 * Everyone = the rest, soonest upcoming first, and contacts with no follow-up
 * date last. The due group renders even when empty ("Nothing due. Nice.").
 */
export function groupContacts(
  contacts: Contact[],
  today: string,
): { due: Contact[]; everyone: Contact[] } {
  const due: Contact[] = [];
  const everyone: Contact[] = [];

  for (const c of contacts) {
    if (c.follow_up_date !== null && c.follow_up_date <= today) due.push(c);
    else everyone.push(c);
  }

  // Earliest follow-up first: the most overdue sits at the top.
  due.sort((a, b) => (a.follow_up_date! < b.follow_up_date! ? -1 : a.follow_up_date! > b.follow_up_date! ? 1 : 0));

  // Soonest upcoming first; nulls (no date set) sort last.
  everyone.sort((a, b) => {
    if (a.follow_up_date === null && b.follow_up_date === null) return 0;
    if (a.follow_up_date === null) return 1;
    if (b.follow_up_date === null) return -1;
    return a.follow_up_date < b.follow_up_date ? -1 : a.follow_up_date > b.follow_up_date ? 1 : 0;
  });

  return { due, everyone };
}

/** The preset next-follow-up options in the log form. Days from "today". */
export const NEXT_FOLLOW_UP_PRESETS = [
  { key: '1w', label: '1 week', days: 7 },
  { key: '2w', label: '2 weeks', days: 14 },
  { key: '1m', label: '1 month', days: 30 },
  { key: 'none', label: 'none', days: null },
] as const;

export type NextFollowUpKey = (typeof NEXT_FOLLOW_UP_PRESETS)[number]['key'];

/** Resolves a preset to an ISO date (or null for "none"), counting from today. */
export function nextFollowUpDate(key: NextFollowUpKey, today: string): string | null {
  const preset = NEXT_FOLLOW_UP_PRESETS.find((p) => p.key === key);
  if (!preset || preset.days === null) return null;
  const base = new Date(`${today}T00:00:00Z`);
  base.setUTCDate(base.getUTCDate() + preset.days);
  return base.toISOString().slice(0, 10);
}
