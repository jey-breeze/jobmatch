'use client';

import { useState } from 'react';
import { cx } from '@/components/ui';
import { NEXT_FOLLOW_UP_PRESETS, type NextFollowUpKey } from './follow-up';

export const TOUCH_KINDS = ['Call', 'Email', 'Coffee', 'Message', 'Other'] as const;
export type TouchKind = (typeof TOUCH_KINDS)[number];

/**
 * The loop, in one form: what happened (kind + optional note), then when to
 * follow up next. The next-date ask is part of Save, never a separate screen —
 * that is what makes logging a touch also keep the clock, which is the whole
 * point of the page.
 *
 * Default next-follow-up is 2 weeks: the design's choice, and a sensible
 * cadence for a job-search contact. Saving with "none" clears the follow-up,
 * which is how a contact leaves the follow-up loop deliberately.
 */
export function LogTouchForm({
  onSave,
  saving,
}: {
  onSave: (input: { kind: TouchKind; note: string; next: NextFollowUpKey }) => void;
  saving: boolean;
}) {
  const [kind, setKind] = useState<TouchKind>('Call');
  const [note, setNote] = useState('');
  const [next, setNext] = useState<NextFollowUpKey>('2w');

  return (
    <div className="rounded-[11px] border border-border bg-background p-[11px]">
      <div className="mb-2 flex flex-wrap gap-1.5" role="group" aria-label="Kind of touch">
        {TOUCH_KINDS.map((k) => (
          <button
            key={k}
            type="button"
            aria-pressed={kind === k}
            onClick={() => setKind(k)}
            className={cx(
              'rounded-lg border px-3 py-1 text-[12px] font-semibold transition',
              'focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent',
              kind === k
                ? 'border-accent bg-accent-soft text-accent-dark'
                : 'border-border-strong bg-surface text-muted hover:bg-background',
            )}
          >
            {k}
          </button>
        ))}
      </div>

      <input
        type="text"
        value={note}
        onChange={(e) => setNote(e.target.value)}
        placeholder="Add a note (optional)"
        className="mb-2 w-full rounded-[9px] border border-border bg-surface px-2.5 py-2 text-sm outline-none transition focus:border-accent"
      />

      <div className="flex flex-wrap items-center gap-1.5 text-[12px] text-muted">
        <span className="mr-0.5">Next follow-up:</span>
        {NEXT_FOLLOW_UP_PRESETS.map((p) => (
          <button
            key={p.key}
            type="button"
            aria-pressed={next === p.key}
            onClick={() => setNext(p.key)}
            className={cx(
              'rounded-full border px-[11px] py-1 text-[11.5px] font-semibold transition',
              'focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent',
              next === p.key
                ? 'border-accent bg-accent-soft text-accent-dark'
                : 'border-border-strong bg-surface text-muted hover:bg-background',
            )}
          >
            {p.label}
          </button>
        ))}
        <button
          type="button"
          disabled={saving}
          onClick={() => onSave({ kind, note: note.trim(), next })}
          className={cx(
            'ml-auto min-h-11 rounded-[9px] bg-accent-dark px-4 py-1.5 text-[12.5px] font-semibold text-accent-fg transition sm:min-h-0',
            'hover:brightness-105 disabled:opacity-60',
            'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground',
          )}
        >
          {saving ? 'Saving…' : 'Save'}
        </button>
      </div>
    </div>
  );
}
