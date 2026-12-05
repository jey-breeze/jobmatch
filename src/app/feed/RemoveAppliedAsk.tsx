'use client';

import { useEffect, useRef } from 'react';

/**
 * "Remove from Applied?", asked on the card before an applied job goes back
 * to the inbox. Asked because it also takes the job's tracker card, and an
 * apply is the one decision people rarely mean to undo. Escape or Cancel
 * closes it; nothing changes until Remove is pressed.
 */
export function RemoveAppliedAsk({ onRemove, onCancel }: { onRemove: () => void; onCancel: () => void }) {
  const remove = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    remove.current?.focus();
  }, []);

  return (
    <div
      role="group"
      aria-labelledby="remove-applied-title"
      onKeyDown={(e) => {
        if (e.key === 'Escape') onCancel();
      }}
      className="w-full rounded-xl border border-border-strong bg-background px-3 py-2.5"
    >
      <p id="remove-applied-title" className="m-0 text-[13px] font-bold">
        Remove from Applied?
      </p>
      <p className="m-0 mt-0.5 text-[12.5px] text-ink-2 [text-wrap:pretty]">
        It goes back to your inbox and comes off your tracker. A tracker card at Interview or later stays.
      </p>
      <div className="mt-2 flex items-center gap-3">
        <button
          ref={remove}
          type="button"
          onClick={onRemove}
          className="rounded-lg border border-border-strong bg-surface px-3 py-1.5 text-[12.5px] font-semibold transition hover:bg-background focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
        >
          Remove from Applied
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="rounded-[3px] text-[12.5px] font-bold text-ink-2 underline underline-offset-2 hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
        >
          Cancel
        </button>
      </div>
    </div>
  );
}
