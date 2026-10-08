import type { StudioPickerJob } from '@/lib/types';

/**
 * Ordering for the Studio job pickers. Pure, so it is tested without a
 * database; `picker-jobs.ts` does the reading.
 */

/**
 * Saved jobs, most recently saved first. `savedAt` maps a job to the time of
 * its latest save decision; a job with none (it shouldn't happen, but the
 * view and the log are read separately) goes last, in the order given.
 */
export function orderBySaveTime(
  jobs: readonly StudioPickerJob[],
  savedAt: ReadonlyMap<string, string>,
): StudioPickerJob[] {
  return jobs
    .map((job, index) => ({ job, index, at: savedAt.get(job.jobId) ?? null }))
    .sort((a, b) => {
      if (a.at && b.at) return b.at.localeCompare(a.at) || a.index - b.index;
      if (a.at) return -1;
      if (b.at) return 1;
      return a.index - b.index;
    })
    .map((x) => x.job);
}

/**
 * Interviews, soonest next step first; ones with no date go last, most
 * recently updated first among themselves.
 */
export function orderInterviews<T extends { nextActionDate: string | null; updatedAt: string }>(
  apps: readonly T[],
): T[] {
  return [...apps].sort((a, b) => {
    if (a.nextActionDate && b.nextActionDate) {
      return a.nextActionDate.localeCompare(b.nextActionDate) || b.updatedAt.localeCompare(a.updatedAt);
    }
    if (a.nextActionDate) return -1;
    if (b.nextActionDate) return 1;
    return b.updatedAt.localeCompare(a.updatedAt);
  });
}

/**
 * The picker's list with the chosen job in it. A link can open a tool on a job
 * that isn't in the list (the extension, a tracker card, a job saved and then
 * applied to), and the chosen job should still show as chosen, so it goes
 * first.
 */
export function withSelected(
  jobs: readonly StudioPickerJob[],
  selected: StudioPickerJob | null,
): StudioPickerJob[] {
  if (!selected) return [...jobs];
  const isSame = (j: StudioPickerJob) =>
    j.jobId === selected.jobId && (selected.applicationId === null || j.applicationId === selected.applicationId);
  return jobs.some(isSame) ? [...jobs] : [selected, ...jobs];
}

/** Case-insensitive match on title or company; an empty search keeps everything. */
export function matchesSearch(job: StudioPickerJob, search: string): boolean {
  const q = search.trim().toLowerCase();
  if (!q) return true;
  return job.title.toLowerCase().includes(q) || job.company.toLowerCase().includes(q);
}
