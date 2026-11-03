'use client';

import { useState, useTransition } from 'react';
import { Alert, Button } from '@/components/ui';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { startFreshAction } from './actions';

/**
 * The escape hatch for a search that changed direction.
 *
 * Weavio learns from every decision, and that memory outlives a profile edit:
 * pivot from finance to supply chain and the affinities learned during the
 * finance era keep steering the feed. This clears them.
 *
 * Confirmed through a real dialog rather than `confirm()` because the action
 * is irreversible — nothing replays the decision log to rebuild the weights —
 * and a native confirm cannot show what survives alongside what does not.
 * Which is the part that matters: the fear is losing the applications, and
 * those are never touched.
 */
export function StartFreshButton({ decisionCount }: { decisionCount: number }) {
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [isPending, startTransition] = useTransition();

  function confirm() {
    setError(null);
    setDone(false);
    startTransition(async () => {
      const result = await startFreshAction();
      if (result.error) setError(result.error);
      else setDone(true);
      setAsking(false);
    });
  }

  return (
    <div className="space-y-2">
      <Button variant="danger" onClick={() => setAsking(true)} disabled={isPending}>
        Start fresh
      </Button>

      <ConfirmDialog
        open={asking}
        title="Start fresh?"
        body={
          <>
            Weavio will forget what it learned from your{' '}
            <strong className="font-semibold text-foreground">
              {decisionCount.toLocaleString()} decision{decisionCount === 1 ? '' : 's'}
            </strong>{' '}
            and go back to default scoring. Your saved jobs, applications, and decision history are
            kept — only the learning resets.
          </>
        }
        confirmLabel="Start fresh"
        pending={isPending}
        onConfirm={confirm}
        onCancel={() => setAsking(false)}
      />

      {error ? <Alert tone="error">{error}</Alert> : null}
      {done ? (
        <Alert tone="success">Done. Your feed will relearn from your next decisions.</Alert>
      ) : null}
    </div>
  );
}
