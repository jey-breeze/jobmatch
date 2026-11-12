import type { FeedGroup } from './group';

/**
 * Every job id the ticked rows stand for. A row is one role, and posted in
 * several cities it carries the other listings in `variantJobIds`; denying the
 * row denies all of them, or another city's listing would take its place.
 */
export function selectionJobIds(groups: readonly Pick<FeedGroup, 'job_id' | 'variantJobIds'>[]): string[] {
  return [...new Set(groups.flatMap((g) => [g.job_id, ...g.variantJobIds]))];
}

/** The rows from one index to another, either way round, both ends included. */
export function rangeBetween<T>(items: readonly T[], from: number, to: number): T[] {
  const [a, b] = from <= to ? [from, to] : [to, from];
  return items.slice(Math.max(0, a), Math.min(items.length - 1, b) + 1);
}
