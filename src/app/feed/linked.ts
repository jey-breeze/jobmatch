import type { FeedGroup } from './group';

/**
 * Where a `?job=` link lands. Home and the browser extension link straight to
 * a role but can't know where it sorts, so without an explicit `?page=` the
 * feed opens on the page that holds it. The role may be folded into another
 * listing's card, which is then the one to open. With `?page=`, or when the
 * role isn't in this tab's list, the requested page stands (clamped).
 */
export function linkedPage(
  groups: Pick<FeedGroup, 'job_id' | 'variantJobIds'>[],
  jobId: string | null,
  requestedPage: number,
  pageGiven: boolean,
  pageSize: number,
): { page: number; openId: string | null } {
  const totalPages = Math.max(1, Math.ceil(groups.length / pageSize));
  const index =
    jobId && !pageGiven ? groups.findIndex((g) => g.job_id === jobId || g.variantJobIds.includes(jobId)) : -1;
  if (index >= 0) return { page: Math.floor(index / pageSize) + 1, openId: groups[index].job_id };
  return { page: Math.min(requestedPage, totalPages), openId: jobId };
}
