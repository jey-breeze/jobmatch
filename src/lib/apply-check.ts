import type { PendingApply } from '@/lib/types';

/**
 * "Did you apply?": clicking Apply opens the posting and records nothing, since
 * only the user knows whether they went through with it. The click is kept here
 * until `ApplyCheck` asks them about it. It stays in this browser, keyed by
 * user, so two accounts on one computer never see each other's jobs.
 *
 * The feed card and the prompt don't know about each other: the card announces
 * the click, and the prompt, which sits in the app shell, announces the answer.
 */

/** A posting nobody has answered for by now is dropped without asking. */
export const PENDING_APPLY_TTL_MS = 7 * 24 * 60 * 60 * 1000;
/** Bounds what one browser holds; the oldest go first. */
export const MAX_PENDING_APPLIES = 20;

const APPLY_OPENED_EVENT = 'weave:apply-opened';
const JOB_APPLIED_EVENT = 'weave:job-applied';

export const pendingApplyKey = (userId: string) => `weave-pending-applies:${userId}`;

// ---------------------------------------------------------------- the list

/** Adds a posting at the front, newest first. Opening one again moves it up. */
export function addPending(list: readonly PendingApply[], job: PendingApply): PendingApply[] {
  return [job, ...list.filter((j) => j.jobId !== job.jobId)].slice(0, MAX_PENDING_APPLIES);
}

export function removePending(list: readonly PendingApply[], jobId: string): PendingApply[] {
  return list.filter((j) => j.jobId !== jobId);
}

/** The postings still worth asking about. */
export function livePending(list: readonly PendingApply[], now: number): PendingApply[] {
  return list.filter((j) => now - j.openedAt < PENDING_APPLY_TTL_MS);
}

const isPendingApply = (value: unknown): value is PendingApply => {
  const j = value as Partial<PendingApply> | null;
  return (
    typeof j === 'object' &&
    j !== null &&
    typeof j.jobId === 'string' &&
    typeof j.title === 'string' &&
    typeof j.company === 'string' &&
    typeof j.openedAt === 'number'
  );
};

/** Reads the stored list, keeping only well-formed entries. */
export function parsePending(raw: string | null): PendingApply[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter(isPendingApply) : [];
  } catch {
    // Not ours or corrupted. Nothing depends on it, so start the list over.
    return [];
  }
}

// ---------------------------------------------------------------- storage

export function readPending(userId: string): PendingApply[] {
  try {
    return parsePending(localStorage.getItem(pendingApplyKey(userId)));
  } catch (err) {
    console.warn('[apply-check] could not read this browser’s storage', err);
    return [];
  }
}

export function writePending(userId: string, list: readonly PendingApply[]): void {
  try {
    if (list.length === 0) localStorage.removeItem(pendingApplyKey(userId));
    else localStorage.setItem(pendingApplyKey(userId), JSON.stringify(list));
  } catch (err) {
    console.warn('[apply-check] could not write this browser’s storage', err);
  }
}

// ---------------------------------------------------------------- events

/** The feed card: the user just left for this posting. */
export function announceApplyOpened(job: Omit<PendingApply, 'openedAt'>): void {
  window.dispatchEvent(new CustomEvent(APPLY_OPENED_EVENT, { detail: job }));
}

export function onApplyOpened(listener: (job: Omit<PendingApply, 'openedAt'>) => void): () => void {
  const handler = (event: Event) => listener((event as CustomEvent<Omit<PendingApply, 'openedAt'>>).detail);
  window.addEventListener(APPLY_OPENED_EVENT, handler);
  return () => window.removeEventListener(APPLY_OPENED_EVENT, handler);
}

/** The prompt: the user said yes, so an open card can show it. */
export function announceJobApplied(jobId: string): void {
  window.dispatchEvent(new CustomEvent(JOB_APPLIED_EVENT, { detail: jobId }));
}

export function onJobApplied(jobId: string, listener: () => void): () => void {
  const handler = (event: Event) => {
    if ((event as CustomEvent<string>).detail === jobId) listener();
  };
  window.addEventListener(JOB_APPLIED_EVENT, handler);
  return () => window.removeEventListener(JOB_APPLIED_EVENT, handler);
}
