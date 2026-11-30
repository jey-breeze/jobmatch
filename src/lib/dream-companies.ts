import { DREAM_FIT_FLOOR, type FeedItem } from '@/lib/types';

/**
 * The pure rules for dream companies (docs/DREAM-COMPANIES-PLAN.md): how
 * their jobs rank, what counts as new at one, and how a company is named.
 * No database or React here, so the rules are unit-tested.
 */

/** A job at one of the person's dream companies. */
export function isDreamJob(item: Pick<FeedItem, 'company_id'>, dreamIds: ReadonlySet<string>): boolean {
  return Boolean(item.company_id && dreamIds.has(item.company_id));
}

/**
 * Best match with dream companies first: their jobs at or above the fit floor
 * move to the top, keeping the order they came in (best score first), and
 * everything else follows in its own order. Below the floor a dream company's
 * job stays where its score puts it. Scores are never changed.
 */
export function dreamFirst<T extends Pick<FeedItem, 'company_id' | 'score'>>(
  items: readonly T[],
  dreamIds: ReadonlySet<string>,
  floor: number = DREAM_FIT_FLOOR,
): T[] {
  if (dreamIds.size === 0) return [...items];
  const lifted: T[] = [];
  const rest: T[] = [];
  for (const item of items) {
    (isDreamJob(item, dreamIds) && item.score >= floor ? lifted : rest).push(item);
  }
  return [...lifted, ...rest];
}

/** How far back Home looks for new roles at dream companies. */
export const NEW_AT_DREAM_DAYS = 7;

/**
 * New roles at dream companies, for Home: undecided, still worth a look (at
 * or above the fit floor), and first seen in the last week. Newest first.
 */
export function newAtDreamCompanies<
  T extends Pick<FeedItem, 'company_id' | 'score' | 'first_seen_at'> & { status: string | null },
>(
  items: readonly T[],
  dreamIds: ReadonlySet<string>,
  now: number,
  floor: number = DREAM_FIT_FLOOR,
): T[] {
  const since = now - NEW_AT_DREAM_DAYS * 24 * 60 * 60 * 1000;
  return items
    .filter(
      (item) =>
        isDreamJob(item, dreamIds) &&
        item.status === 'pending' &&
        item.score >= floor &&
        Date.parse(item.first_seen_at) >= since,
    )
    .sort((a, b) => Date.parse(b.first_seen_at) - Date.parse(a.first_seen_at));
}

/**
 * A company's name for display. Most companies carry the name from their
 * jobs ("ConsumerEdge"); a few only have their job board's slug
 * ("hinge-health"), which reads better as "Hinge Health". A name with
 * capitals or spaces is already a real name and is left alone.
 */
export function companyLabel(name: string): string {
  const trimmed = name.trim();
  if (!/^[a-z0-9]+(?:[-_.][a-z0-9]+)*$/.test(trimmed)) return trimmed;
  return trimmed
    .split(/[-_.]/)
    .map((word) => (/^\d/.test(word) ? word : word.charAt(0).toUpperCase() + word.slice(1)))
    .join(' ');
}

/** What the person typed, tidied for a request: one space between words, 2 to 80 characters. */
export function requestedCompanyName(input: string): string | null {
  const name = input.replace(/\s+/g, ' ').trim();
  return name.length >= 2 && name.length <= 80 ? name : null;
}
