import type { FeedGroup } from './group';

/**
 * Denying a job straight from the feed list.
 *
 * Nothing is written while the undo window is open, because `decisions` is
 * append-only and has no way to take a deny back. The row hides at once and
 * Undo simply cancels the write.
 */

/** How long after the last click Undo stays available. */
export const UNDO_WINDOW_MS = 5000;

/** One card in the list: the listing it shows, and the same role elsewhere. */
export interface DismissedRole {
  jobId: string;
  variantJobIds: string[];
}

export function toDismissedRole(group: Pick<FeedGroup, 'job_id' | 'variantJobIds'>): DismissedRole {
  return { jobId: group.job_id, variantJobIds: group.variantJobIds };
}

/**
 * Every listing the roles cover, each once.
 *
 * A card can stand for one role in six cities. Denying only the listing on the
 * card would promote the next city into its place, and the dismissed role
 * would be back in the list a moment later.
 */
export function roleJobIds(roles: readonly DismissedRole[]): string[] {
  return [...new Set(roles.flatMap((r) => [r.jobId, ...r.variantJobIds]))].filter(Boolean);
}

/**
 * The list without roles waiting on their write.
 *
 * Only pending rows are hidden. A denied job is in `hidden` for the rest of the
 * session, and it has to stay visible on the Denied tab.
 */
export function withoutDismissed<G extends Pick<FeedGroup, 'job_id' | 'status'>>(
  groups: readonly G[],
  hidden: ReadonlySet<string>,
): G[] {
  return groups.filter((g) => g.status !== 'pending' || !hidden.has(g.job_id));
}

/** The toast line for what is waiting to be denied. */
export function dismissedMessage(groups: readonly Pick<FeedGroup, 'title'>[]): string {
  return groups.length === 1 ? `Denied ${groups[0].title}` : `Denied ${groups.length} jobs`;
}
