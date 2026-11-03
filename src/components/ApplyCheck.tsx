'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState, useTransition } from 'react';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { alreadyApplied, recordDecision } from '@/app/feed/actions';
import {
  addPending,
  announceJobApplied,
  livePending,
  onApplyOpened,
  pendingApplyKey,
  readPending,
  removePending,
  writePending,
} from '@/lib/apply-check';
import type { PendingApply } from '@/lib/types';

/**
 * Asks "Did you apply?" about a posting the user left Weavio for, when they come
 * back: to this tab, to this window, or to any Weavio page later. Yes records the
 * same `applied` decision the Apply button used to; Not yet records nothing.
 * Lives in the app shell so the answer doesn't depend on which page they land on.
 */
export function ApplyCheck({ userId }: { userId: string }) {
  const router = useRouter();
  const [asking, setAsking] = useState<PendingApply | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, startSaving] = useTransition();
  const checking = useRef(false);

  const check = useCallback(async () => {
    if (checking.current) return;
    if (livePending(readPending(userId), Date.now()).length === 0) return;
    checking.current = true;
    try {
      // A job can be marked applied without this prompt (the extension, the
      // tracker, another device), and asking about it again would be noise.
      const ids = readPending(userId).map((j) => j.jobId);
      const { applied } = await alreadyApplied(ids);
      const known = new Set(applied);
      // Read again: a click may have landed while that was in flight.
      const list = livePending(readPending(userId), Date.now()).filter((j) => !known.has(j.jobId));
      writePending(userId, list);
      setAsking((current) => current ?? list[0] ?? null);
    } finally {
      checking.current = false;
    }
  }, [userId]);

  useEffect(() => {
    const stopListening = onApplyOpened((job) => {
      writePending(userId, addPending(readPending(userId), { ...job, openedAt: Date.now() }));
    });
    const onReturn = () => {
      if (document.visibilityState === 'visible') void check();
    };
    // Answered in another Weavio tab: close this one's copy of the question.
    const onStorage = (event: StorageEvent) => {
      if (event.key !== pendingApplyKey(userId)) return;
      const list = readPending(userId);
      setAsking((current) => (current && list.some((j) => j.jobId === current.jobId) ? current : null));
    };

    document.addEventListener('visibilitychange', onReturn);
    window.addEventListener('focus', onReturn);
    window.addEventListener('storage', onStorage);
    void check();
    return () => {
      stopListening();
      document.removeEventListener('visibilitychange', onReturn);
      window.removeEventListener('focus', onReturn);
      window.removeEventListener('storage', onStorage);
    };
  }, [userId, check]);

  function moveOn(job: PendingApply) {
    writePending(userId, removePending(readPending(userId), job.jobId));
    setError(null);
    setAsking(null);
    void check();
  }

  function confirmApplied(job: PendingApply) {
    setError(null);
    startSaving(async () => {
      const res = await recordDecision(job.jobId, 'applied', [], '');
      if (res?.error) {
        setError(res.error);
        return;
      }
      announceJobApplied(job.jobId);
      moveOn(job);
      router.refresh();
    });
  }

  return (
    <ConfirmDialog
      open={asking !== null}
      title="Did you apply?"
      body={
        asking ? (
          <>
            <span className="font-semibold text-foreground">{asking.title}</span> at {asking.company}
            {error ? <span className="mt-2 block text-danger">{error}</span> : null}
          </>
        ) : null
      }
      confirmLabel="Yes, I applied"
      cancelLabel="Not yet"
      tone="primary"
      pending={saving}
      onConfirm={() => {
        if (asking) confirmApplied(asking);
      }}
      onCancel={() => {
        if (asking) moveOn(asking);
      }}
    />
  );
}
