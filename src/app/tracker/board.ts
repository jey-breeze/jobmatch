import { APPLICATION_STAGES, type ApplicationStage } from '@/lib/types';

/** A tracker card: an application joined with its job + this user's match score. */
export interface ApplicationCard {
  id: string;
  jobId: string | null;
  title: string;
  company: string;
  url: string | null;
  score: number | null;
  stage: ApplicationStage;
  nextActionDate: string | null;
  nextActionNote: string | null;
}

export interface StageColumn {
  stage: ApplicationStage;
  label: string;
  cards: ApplicationCard[];
}

export const STAGE_LABELS: Record<ApplicationStage, string> = {
  saved: 'Saved',
  applied: 'Applied',
  interview: 'Interview',
  offer: 'Offer',
  closed: 'Closed',
};

/** One column per stage, in pipeline order, each holding its cards. */
export function groupByStage(cards: ApplicationCard[]): StageColumn[] {
  return APPLICATION_STAGES.map((stage) => ({
    stage,
    label: STAGE_LABELS[stage],
    cards: cards.filter((c) => c.stage === stage),
  }));
}

/**
 * How many cards have a next action due on or before `today` — the behavior
 * driver surfaced in the summary bar. Closed cards are excluded: a rejected or
 * accepted application needs no follow-up. `today` is an ISO date (YYYY-MM-DD).
 */
export function countDueActions(cards: ApplicationCard[], today: string): number {
  return cards.filter(
    (c) => c.stage !== 'closed' && c.nextActionDate !== null && c.nextActionDate <= today,
  ).length;
}

/**
 * Normalizes a next-action editor's raw inputs to what gets stored: a valid
 * YYYY-MM-DD date or null, and a trimmed note or null. Used by both the client
 * editor and the server action (never trust the client's copy).
 */
export function normalizeActionInput(
  date: string,
  note: string,
): { date: string | null; note: string | null } {
  return {
    date: /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null,
    note: note.trim() ? note.trim() : null,
  };
}

/** Compact next-action label: "overdue" / "due today" / "Mon D". ISO dates. */
export function formatActionDate(iso: string, today: string): string {
  if (iso < today) return 'overdue';
  if (iso === today) return 'due today';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  // A date-only ISO string parses as UTC midnight; format in UTC too, or a
  // behind-UTC local zone renders the previous calendar day.
  return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(
    date,
  );
}
