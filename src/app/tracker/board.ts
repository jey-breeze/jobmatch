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
  /**
   * When the card entered the stage it is in now, from `application_events`.
   *
   * Null when nothing records it — cards that moved before the event log
   * existed. That is a real state, not a placeholder: render no age rather
   * than falling back to `created_at` or `updated_at`, both of which describe
   * something other than the stage change.
   */
  stageEnteredAt: string | null;
  /** Interview-coach readiness for this application: how much practice and how
   *  the last scored session went. */
  coach: CoachReadiness;
}

/** One coach session, trimmed to what the readiness summary needs. */
export interface CoachSessionSummary {
  createdAt: string;
  completedAt: string | null;
  /** Mean content score of that session's answers, or null when unscored. */
  meanContentScore: number | null;
}

/** What the tracker shows about practice for one application. */
export interface CoachReadiness {
  sessions: number;
  lastContentScore: number | null;
  lastPracticedAt: string | null;
}

/**
 * Reduce a card's coach sessions to its readiness: how many, when it was last
 * practiced, and the mean content score of the most recent session that was
 * actually scored (an abandoned or unscored session still counts toward the
 * total and the timestamp, but not the score). Pure, so it is unit-tested with
 * hand-built sessions.
 */
export function summarizeCoachSessions(rows: CoachSessionSummary[]): CoachReadiness {
  if (rows.length === 0) return { sessions: 0, lastContentScore: null, lastPracticedAt: null };
  const at = (r: CoachSessionSummary) => r.completedAt ?? r.createdAt;
  const byRecency = [...rows].sort((a, b) => (at(a) < at(b) ? 1 : at(a) > at(b) ? -1 : 0));
  const lastScored = byRecency.find((r) => r.meanContentScore !== null);
  return {
    sessions: rows.length,
    lastContentScore: lastScored ? Math.round(lastScored.meanContentScore as number) : null,
    lastPracticedAt: at(byRecency[0]),
  };
}

/** The one-line readiness note on an interview-stage card. */
export function readinessNote(c: CoachReadiness): string {
  if (c.sessions === 0) return 'Not practiced yet';
  const times = c.sessions === 1 ? 'once' : c.sessions === 2 ? 'twice' : `${c.sessions} times`;
  return c.lastContentScore !== null ? `Practiced ${times}, last score ${c.lastContentScore}` : `Practiced ${times}`;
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

/**
 * Per-stage accent, drawn entirely from the Loom tokens so it stays theme-aware.
 * The progression reads as heat up the pipeline: neutral (saved) → clay in
 * motion (applied) → gold (interview) → green win-in-sight (offer) → faded
 * (closed). `dot` tints the column header marker; `soft` tints the header pill.
 */
export const STAGE_ACCENT: Record<ApplicationStage, { dot: string; text: string; soft: string }> = {
  saved: { dot: 'bg-muted', text: 'text-muted', soft: 'bg-muted/10' },
  applied: { dot: 'bg-accent', text: 'text-accent', soft: 'bg-accent/10' },
  interview: { dot: 'bg-warning', text: 'text-warning', soft: 'bg-warning/10' },
  offer: { dot: 'bg-success', text: 'text-success', soft: 'bg-success/10' },
  closed: { dot: 'bg-border', text: 'text-muted', soft: 'bg-background' },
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
 * How many cards a column shows before "Show more". Columns filled up fast
 * (feedback 1f): Saved collects every role a user saves, and Closed only
 * grows. Closed shows fewer because its cards need nothing more.
 */
export const COLUMN_PREVIEW: Record<ApplicationStage, number> = {
  saved: 6,
  applied: 6,
  interview: 6,
  offer: 6,
  closed: 3,
};

/**
 * A column's cards in the order worth reading them: follow-ups due today or
 * overdue first (soonest first), then the cards that moved into this stage
 * most recently. Cards with no recorded move keep their incoming order (newest
 * application first) after those. `today` is an ISO date (YYYY-MM-DD).
 */
export function orderColumn(cards: ApplicationCard[], today: string): ApplicationCard[] {
  const due = (c: ApplicationCard) =>
    c.stage !== 'closed' && c.nextActionDate !== null && c.nextActionDate <= today ? c.nextActionDate : null;
  return cards
    .map((card, index) => ({ card, index, due: due(card) }))
    .sort((a, b) => {
      if (a.due !== null || b.due !== null) {
        if (a.due === null) return 1;
        if (b.due === null) return -1;
        if (a.due !== b.due) return a.due < b.due ? -1 : 1;
      }
      const ea = a.card.stageEnteredAt;
      const eb = b.card.stageEnteredAt;
      if (ea !== eb) {
        if (ea === null) return 1;
        if (eb === null) return -1;
        return ea > eb ? -1 : 1;
      }
      return a.index - b.index;
    })
    .map((x) => x.card);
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
