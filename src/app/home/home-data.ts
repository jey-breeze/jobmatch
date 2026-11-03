/**
 * Pure logic behind the home page. No I/O, no JSX.
 *
 * Home answers "what do I do right now?" in five seconds. Every number on it
 * is real, and several things the page could plausibly say are deliberately
 * unsayable — see `LIFECYCLE` and the note on the pending count below.
 */

/** How many roles a day's queue holds. */
export const QUEUE_SIZE = 12;

/** Rows shown in the queue preview; the rest collapse into "+ N more". */
export const PREVIEW_ROWS = 3;

/** Days of history in the streak. */
export const STREAK_DAYS = 7;

// ------------------------------------------------------------- needs you

/** Why an item is asking for attention. Ordering and copy derive from this. */
export type NeedsYouKind = 'follow_up' | 'contact' | 'offer' | 'closed' | 'practice_before_interview';

export interface NeedsYouItem {
  id: string;
  kind: NeedsYouKind;
  title: string;
  /** The second line. One variable-length string, on its own row. */
  detail: string;
  /** Days since the clock started — always short, always fixed-width. */
  ageDays: number;
  overdue: boolean;
  /** Where the row's button goes, and what it says. */
  href: string;
  actionLabel: string;
}

/**
 * Order: overdue first, then oldest, then source order.
 *
 * Deliberately not grouped by where the item came from. A follow-up and a
 * contact reminder are the same thing to the reader — something with a date on
 * it — and splitting them into "Applications" and "Contacts" sections would
 * make the page reflect our tables rather than their day.
 */
export function sortNeedsYou(items: NeedsYouItem[]): NeedsYouItem[] {
  return items
    .map((item, index) => ({ item, index }))
    .sort((a, b) => {
      if (a.item.overdue !== b.item.overdue) return a.item.overdue ? -1 : 1;
      if (a.item.ageDays !== b.item.ageDays) return b.item.ageDays - a.item.ageDays;
      return a.index - b.index; // stable: ties keep source order
    })
    .map(({ item }) => item);
}

// ------------------------------------------------------------- lifecycle

/**
 * Which version of the page a user gets, derived from their own data.
 *
 * Never stored as a flag: a flag can disagree with reality, and this cannot.
 * `day_one` is the primary design rather than an empty state — it is the only
 * version every user is guaranteed to see, and it renders as an invitation
 * with two bubbles rather than a page with holes in it.
 */
export type Lifecycle = 'day_one' | 'active';

export function lifecycleFor(decisionCount: number, applicationCount: number): Lifecycle {
  return decisionCount === 0 && applicationCount === 0 ? 'day_one' : 'active';
}

/** Days after finishing onboarding that the toolkit stays on the page. */
export const TOOLKIT_DAYS = 7;

/**
 * Whether Home shows "Your toolkit": the one line tour of each tool.
 *
 * Derived, like the lifecycle, never a stored "dismissed" flag. Day one alone
 * was too short: it ends at the first save, which for most people is a
 * minute in, before they've found the Studio. So it stays for the first week
 * after onboarding, and always on day one.
 */
export function showToolkit(lifecycle: Lifecycle, daysSinceOnboarding: number | null): boolean {
  if (lifecycle === 'day_one') return true;
  return daysSinceOnboarding !== null && daysSinceOnboarding < TOOLKIT_DAYS;
}

// ----------------------------------------------------------------- queue

export interface QueueCopy {
  headline: string;
  /** Null when the headline says it all. */
  body: string | null;
}

/**
 * The queue's headline and body.
 *
 * Once the user is active, the headline carries the count and the top score
 * in one line, and the body only appears when it has something to add.
 *
 * The body tells the truth about decline. Scores fall as a user works through
 * their matches — the strong ones go first — so a page that stayed upbeat
 * would be visibly wrong by week three. Past a threshold it says so and
 * suggests widening the search, which is the actual remedy.
 *
 * Scores are never relabelled "Strong" or "Excellent". The median match is
 * around 40 and only 4.4% reach 75; those words would be lies, and the number
 * is honest on its own.
 */
export function queueCopy(
  lifecycle: Lifecycle,
  queued: number,
  topScore: number | null,
  reviewedTotal: number,
): QueueCopy {
  if (lifecycle === 'day_one') {
    return {
      headline: `Your first ${queued} roles`,
      body: 'Ranked best-first. Save the ones worth a look, deny the rest. It takes about two minutes, and every decision sharpens what we show you tomorrow.',
    };
  }

  const roles = `${queued} ${queued === 1 ? 'role' : 'roles'}`;

  if (topScore === null) {
    return {
      headline: `${roles}, best first`,
      body: 'Ranked best-first. Save the ones worth a look, deny the rest.',
    };
  }

  const headline = `${roles}, your best match is ${topScore}%`;

  // Below this the pile has genuinely thinned, and saying so is more useful
  // than encouragement the scores contradict.
  if (topScore < 70) {
    return {
      headline,
      body: `You've reviewed ${reviewedTotal} roles, and the strong ones are getting rarer. It may be worth widening your titles or locations.`,
    };
  }

  return { headline, body: null };
}

/**
 * The "+ N more, down to X" line under the preview.
 *
 * Returns null when the queue is short enough that every row is already shown
 * — "+ 0 more" is noise.
 *
 * Note what this does NOT say: how many roles are pending overall. That number
 * is 1,613 and climbing, and putting it on the page turns a finishable task
 * into a backlog the user can never clear. The pile is a warehouse, not a goal.
 */
export function moreLine(queued: number, lowestScore: number | null): string | null {
  const hidden = queued - PREVIEW_ROWS;
  if (hidden <= 0 || lowestScore === null) return null;
  return `+ ${hidden} more, down to ${lowestScore}`;
}

// ---------------------------------------------------------------- streak

/**
 * Seven bars, oldest to newest, filled on days the user reviewed anything.
 *
 * `activeDates` are local YYYY-MM-DD strings; `today` anchors the window.
 * There is no Day 1 form — with no history the bars would all be empty, which
 * reads as a goal already failed rather than a record not yet started.
 *
 * It never nags. A gap is drawn in a quiet grey and carries no copy.
 */
export function streakBars(activeDates: Set<string>, today: string): boolean[] {
  const [y, m, d] = today.split('-').map(Number);
  const bars: boolean[] = [];
  for (let i = STREAK_DAYS - 1; i >= 0; i--) {
    const day = new Date(Date.UTC(y, m - 1, d - i));
    bars.push(activeDates.has(day.toISOString().slice(0, 10)));
  }
  return bars;
}

export function streakLabel(bars: boolean[]): string {
  return `${bars.filter(Boolean).length} of the last ${bars.length} days`;
}
