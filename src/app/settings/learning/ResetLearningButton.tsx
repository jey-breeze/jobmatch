'use client';

import { useState, useTransition } from 'react';
import { Alert, Button } from '@/components/ui';
import { resetLearningAction } from './actions';

export function ResetLearningButton() {
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function onClick() {
    if (!confirm('Reset learning back to defaults? This clears every learned weight and token affinity — it does not delete your decision history.')) {
      return;
    }
    setError(null);
    startTransition(async () => {
      const result = await resetLearningAction();
      if (result.error) setError(result.error);
    });
  }

  return (
    <div className="space-y-2">
      <Button variant="danger" onClick={onClick} disabled={isPending}>
        {isPending ? 'Resetting…' : 'Reset learning'}
      </Button>
      {error ? <Alert tone="error">{error}</Alert> : null}
    </div>
  );
}
