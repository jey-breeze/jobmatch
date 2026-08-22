'use client';

import { useState, useTransition } from 'react';
import { cx } from '@/components/ui';
import { setNextAction } from './actions';
import { formatActionDate } from './board';

/**
 * Inline editor for a card's next action — the behavior-driver field. Collapsed,
 * it's the date label (red when due) or a "+ Set next action" prompt; clicking
 * opens a date + note form. Save/Clear call the server action, which revalidates
 * /tracker.
 */
export function NextActionEditor({
  id,
  date,
  note,
  today,
}: {
  id: string;
  date: string | null;
  note: string | null;
  today: string;
}) {
  const [open, setOpen] = useState(false);
  const [isPending, startTransition] = useTransition();
  const [dateVal, setDateVal] = useState(date ?? '');
  const [noteVal, setNoteVal] = useState(note ?? '');
  const [error, setError] = useState<string | null>(null);

  const overdue = date !== null && date <= today;
  const inputClass =
    'w-full rounded-lg border border-border bg-surface px-2 py-1 text-xs outline-none focus:border-accent focus:ring-1 focus:ring-accent';

  function save(nextDate: string, nextNote: string) {
    setError(null);
    startTransition(async () => {
      const res = await setNextAction(id, nextDate, nextNote);
      if (res.error) setError(res.error);
      else setOpen(false);
    });
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => {
          setDateVal(date ?? '');
          setNoteVal(note ?? '');
          setOpen(true);
        }}
        className={cx(
          'text-left text-xs hover:underline',
          date ? (overdue ? 'font-semibold text-danger' : 'text-muted') : 'text-accent',
        )}
      >
        {date
          ? `${note ? `${note} · ` : ''}${formatActionDate(date, today)}`
          : '+ Set next action'}
      </button>
    );
  }

  return (
    <div className="flex flex-col gap-1.5">
      <input
        type="date"
        aria-label="Next action date"
        value={dateVal}
        onChange={(e) => setDateVal(e.target.value)}
        className={inputClass}
      />
      <input
        type="text"
        aria-label="Next action note"
        placeholder="Note (optional)"
        value={noteVal}
        maxLength={80}
        onChange={(e) => setNoteVal(e.target.value)}
        className={inputClass}
      />
      <div className="flex flex-wrap gap-1.5">
        <button
          type="button"
          onClick={() => save(dateVal, noteVal)}
          disabled={isPending}
          className="rounded-lg px-2.5 py-1 text-xs font-semibold text-accent-fg transition [background-image:linear-gradient(180deg,var(--accent-strong),var(--accent-dark))] hover:brightness-105 disabled:opacity-50"
        >
          {isPending ? 'Saving…' : 'Save'}
        </button>
        <button
          type="button"
          onClick={() => {
            setOpen(false);
            setError(null);
          }}
          className="rounded-lg border border-border px-2 py-1 text-xs text-muted hover:text-foreground"
        >
          Cancel
        </button>
        {date ? (
          <button
            type="button"
            onClick={() => save('', '')}
            disabled={isPending}
            className="rounded-lg px-2 py-1 text-xs text-danger hover:underline disabled:opacity-50"
          >
            Clear
          </button>
        ) : null}
      </div>
      {error ? <p className="text-xs text-danger">{error}</p> : null}
    </div>
  );
}
