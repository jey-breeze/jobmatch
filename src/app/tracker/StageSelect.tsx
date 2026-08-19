'use client';

import { useState, useTransition } from 'react';
import { cx } from '@/components/ui';
import { APPLICATION_STAGES, type ApplicationStage } from '@/lib/types';
import { updateApplicationStage } from './actions';
import { STAGE_LABELS } from './board';

/**
 * Per-card stage picker. Moving a card calls the server action, which
 * revalidates /tracker so the card re-renders into its new column. A failed
 * move surfaces inline rather than silently reverting.
 */
export function StageSelect({ id, stage }: { id: string; stage: ApplicationStage }) {
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  return (
    <div>
      <select
        aria-label="Move to stage"
        defaultValue={stage}
        disabled={isPending}
        onChange={(e) => {
          const next = e.target.value;
          setError(null);
          startTransition(async () => {
            const result = await updateApplicationStage(id, next);
            if (result.error) setError(result.error);
          });
        }}
        className={cx(
          'w-full rounded-lg border border-border bg-surface px-2 py-1 text-xs text-muted',
          'outline-none focus:border-accent focus:ring-1 focus:ring-accent',
          isPending && 'opacity-50',
        )}
      >
        {APPLICATION_STAGES.map((s) => (
          <option key={s} value={s}>
            {STAGE_LABELS[s]}
          </option>
        ))}
      </select>
      {error ? <p className="mt-1 text-xs text-red-600">{error}</p> : null}
    </div>
  );
}
