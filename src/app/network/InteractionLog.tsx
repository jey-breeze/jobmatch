'use client';

import { useState, useTransition } from 'react';
import type { ContactInteraction } from '@/lib/types';
import { addInteraction, deleteInteraction } from './actions';
import { INTERACTION_KINDS, formatInteractionDate } from './interactions';

const inputClass =
  'rounded-lg border border-border bg-surface px-2 py-1 text-xs outline-none focus:border-accent focus:ring-1 focus:ring-accent';

/** Expandable touchpoint log for a contact: list + add + delete. */
export function InteractionLog({
  contactId,
  interactions,
  today,
}: {
  contactId: string;
  interactions: ContactInteraction[];
  today: string;
}) {
  const [open, setOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const [kind, setKind] = useState('');
  const [date, setDate] = useState(today);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function add() {
    setError(null);
    startTransition(async () => {
      const res = await addInteraction(contactId, { kind, occurred_on: date, note });
      if (res.error) {
        setError(res.error);
      } else {
        setKind('');
        setNote('');
        setDate(today);
        setAdding(false);
      }
    });
  }

  function del(id: string) {
    startTransition(async () => {
      await deleteInteraction(id);
    });
  }

  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="text-xs font-medium text-accent hover:underline"
      >
        {open ? 'Hide log' : `Log (${interactions.length})`}
      </button>

      {open ? (
        <div className="mt-2 space-y-2">
          {interactions.length === 0 ? (
            <p className="text-xs text-muted">No interactions logged yet.</p>
          ) : (
            <ul className="space-y-1.5">
              {interactions.map((i) => (
                <li key={i.id} className="flex items-start gap-2 text-xs">
                  <span className="whitespace-nowrap text-muted">
                    {formatInteractionDate(i.occurred_on)}
                  </span>
                  {i.kind ? (
                    <span className="rounded bg-border/60 px-1.5 py-0.5 text-muted">{i.kind}</span>
                  ) : null}
                  <span className="flex-1">{i.note}</span>
                  <button
                    type="button"
                    onClick={() => del(i.id)}
                    disabled={isPending}
                    aria-label="Delete interaction"
                    className="text-muted hover:text-danger disabled:opacity-50"
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
          )}

          {adding ? (
            <div className="space-y-1.5 rounded-lg border border-border p-2">
              <div className="flex flex-wrap gap-1.5">
                <input
                  list="interaction-kinds"
                  value={kind}
                  placeholder="Type"
                  onChange={(e) => setKind(e.target.value)}
                  className={`${inputClass} w-24`}
                />
                <input
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className={inputClass}
                />
                <datalist id="interaction-kinds">
                  {INTERACTION_KINDS.map((k) => (
                    <option key={k} value={k} />
                  ))}
                </datalist>
              </div>
              <input
                type="text"
                value={note}
                placeholder="What happened?"
                maxLength={280}
                onChange={(e) => setNote(e.target.value)}
                className={`${inputClass} w-full`}
              />
              {error ? <p className="text-xs text-danger">{error}</p> : null}
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={add}
                  disabled={isPending}
                  className="rounded-lg px-2.5 py-1 text-xs font-semibold text-accent-fg transition [background-image:linear-gradient(180deg,var(--accent-strong),var(--accent-dark))] hover:brightness-105 disabled:opacity-50"
                >
                  {isPending ? 'Saving…' : 'Save'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAdding(false);
                    setError(null);
                  }}
                  className="rounded-lg border border-border px-2 py-1 text-xs text-muted hover:text-foreground"
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setAdding(true)}
              className="text-xs text-accent hover:underline"
            >
              + Log interaction
            </button>
          )}
        </div>
      ) : null}
    </div>
  );
}
