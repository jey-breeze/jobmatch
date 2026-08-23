'use client';

import { useState, useTransition } from 'react';
import { Alert, Button } from '@/components/ui';
import { startFreshAction } from './actions';

/**
 * The escape hatch for a search that changed direction.
 *
 * Weave learns from every decision, and that memory outlives a profile edit:
 * pivot from finance roles to supply chain and the affinities learned during
 * the finance era keep steering the feed. This clears them. It lives here,
 * in plain words, instead of on the old Learning tab — the model's internals
 * were debugging output, but forgetting them is a real user action.
 */
export function StartFreshButton() {
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [isPending, startTransition] = useTransition();

  function onClick() {
    if (!confirm("Forget what Weave has learned from your past decisions? Your decision history and applications are kept — only the learned preferences reset.")) {
      return;
    }
    setError(null);
    setDone(false);
    startTransition(async () => {
      const result = await startFreshAction();
      if (result.error) setError(result.error);
      else setDone(true);
    });
  }

  return (
    <div className="space-y-2">
      <Button variant="danger" onClick={onClick} disabled={isPending}>
        {isPending ? 'Resetting…' : 'Start fresh'}
      </Button>
      {error ? <Alert tone="error">{error}</Alert> : null}
      {done ? <Alert tone="success">Done. Your feed will relearn from your next decisions.</Alert> : null}
    </div>
  );
}
