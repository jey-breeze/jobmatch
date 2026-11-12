'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { DenyReason } from '@/lib/types';
import { denyJobs } from './actions';

/**
 * A deny that waits a few seconds before it's saved, so it can be undone.
 *
 * `decisions` is append-only and there is no "un-deny", so the only clean undo
 * is not writing the row yet. While it waits, the screen already shows the
 * jobs as denied and offers Undo and the reasons. Picking a reason saves it at
 * once with that reason; otherwise it saves when the wait ends, or straight
 * away if the screen goes (another job opened, another page).
 *
 * Closing the browser tab during the wait loses that deny: a Server Action
 * can't be sent while the page unloads. The wait is short for that reason.
 */

export const DENY_UNDO_MS = 6000;

export interface PendingDeny {
  jobIds: string[];
  /** What the toast calls it: "this job", "12 jobs". */
  label: string;
  /** Reasons picked before denying (the bulk bar). More can be added before it's saved. */
  reasons: DenyReason[];
}

export function useDeferredDeny({
  onSaved,
  onFailed,
}: {
  /** After the deny is written. */
  onSaved?: (jobIds: string[]) => void;
  /** The write failed; the jobs were not denied. */
  onFailed?: (jobIds: string[], error: string) => void;
} = {}) {
  const [pending, setPending] = useState<PendingDeny | null>(null);
  const [saving, setSaving] = useState(false);
  const pendingRef = useRef<PendingDeny | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const callbacks = useRef({ onSaved, onFailed });
  useEffect(() => {
    callbacks.current = { onSaved, onFailed };
  }, [onSaved, onFailed]);

  const clearTimer = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };

  const write = useCallback(async (deny: PendingDeny, reasons: DenyReason[]) => {
    setSaving(true);
    const result = await denyJobs(deny.jobIds, reasons);
    setSaving(false);
    // A failed write reports every job back as not denied; a failed learning
    // step after a good write keeps the denies and only reports the error.
    if (result.denied === 0) callbacks.current.onFailed?.(deny.jobIds, result.error ?? 'Deny failed.');
    else if (result.error) callbacks.current.onFailed?.([], result.error);
    else callbacks.current.onSaved?.(deny.jobIds);
  }, []);

  /** Saves what's waiting now, adding these reasons to any picked before. */
  const commit = useCallback(
    (reasons: DenyReason[] = []) => {
      const deny = pendingRef.current;
      if (!deny) return;
      clearTimer();
      pendingRef.current = null;
      setPending(null);
      void write(deny, [...new Set([...deny.reasons, ...reasons])]);
    },
    [write],
  );

  /** Starts a deny. One that is already waiting is saved first. */
  const start = useCallback(
    (deny: PendingDeny) => {
      commit();
      pendingRef.current = deny;
      setPending(deny);
      clearTimer();
      timer.current = setTimeout(() => commit(), DENY_UNDO_MS);
    },
    [commit],
  );

  /** Cancels the waiting deny. Nothing was written. */
  const undo = useCallback((): string[] => {
    const deny = pendingRef.current;
    clearTimer();
    pendingRef.current = null;
    setPending(null);
    return deny?.jobIds ?? [];
  }, []);

  // Leaving the screen saves what's waiting rather than dropping it.
  useEffect(
    () => () => {
      const deny = pendingRef.current;
      clearTimer();
      pendingRef.current = null;
      if (deny) void denyJobs(deny.jobIds, deny.reasons);
    },
    [],
  );

  return { pending, saving, start, commit, undo };
}
