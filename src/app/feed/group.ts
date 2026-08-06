import type { FeedItem } from '@/lib/types';

/**
 * Collapses near-identical listings into one card.
 *
 * Several boards post the same role once per city — LawnStarter lists an
 * identical "Staff Product Engineer" for six LatAm cities, which took 8 of the
 * top 10 feed slots on real data. They are genuinely distinct jobs (different
 * locations, different URLs), so ingestion keeps them separate; the feed just
 * shouldn't repeat the same role nine times before showing anything else.
 */

export interface FeedGroup extends FeedItem {
  /** Total listings represented by this card, including this one. */
  variantCount: number;
  /** Locations of the other listings in the group, deduped and ordered. */
  variantLocations: string[];
  /** Job ids of the other listings, so actions can apply to the whole group. */
  variantJobIds: string[];
}

/** Trailing "(Mexico City)" / "- Remote, US" style qualifiers. */
const TRAILING_QUALIFIER = /\s*[([][^()[\]]*[)\]]\s*$|\s+[-–—]\s+[^-–—]{0,40}$/;

function normalize(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** Grouping key: same company + same role once location qualifiers are stripped. */
export function roleKey(item: Pick<FeedItem, 'company' | 'title'>): string {
  const bareTitle = item.title.replace(TRAILING_QUALIFIER, '').trim() || item.title;
  return `${normalize(item.company)}|${normalize(bareTitle)}`;
}

/**
 * Groups an already-sorted list, keeping the highest-scoring listing as the
 * representative. Input order is preserved — the caller sorts by score.
 */
export function groupFeedItems(items: FeedItem[]): FeedGroup[] {
  const byKey = new Map<string, FeedGroup>();
  const order: string[] = [];

  for (const item of items) {
    const key = roleKey(item);
    const existing = byKey.get(key);

    if (!existing) {
      byKey.set(key, {
        ...item,
        variantCount: 1,
        variantLocations: [],
        variantJobIds: [],
      });
      order.push(key);
      continue;
    }

    existing.variantCount += 1;
    existing.variantJobIds.push(item.job_id);
    if (item.location && !existing.variantLocations.includes(item.location)) {
      existing.variantLocations.push(item.location);
    }
  }

  return order.map((key) => byKey.get(key)!);
}
