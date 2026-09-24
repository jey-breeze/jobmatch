'use client';

import { Button, cx } from '@/components/ui';

/**
 * One bar for the whole page, shown only when something is unsaved.
 *
 * It names its side effect every time rather than only on first use: saving
 * here rescores every match and reorders the feed, which is a bigger
 * consequence than "save" implies, and a consequence the reader has usually
 * forgotten by their second visit.
 *
 * Discard sits left of Save and stays secondary. Destructive-adjacent-first is
 * how people discard work they meant to keep.
 */
export function SaveBar({
  visible,
  pending = false,
  onDiscard,
  onSave,
  note = { long: 'saving rescores every match, your feed order will change', short: 'rescores every match' },
  saveLabel = { idle: 'Save and rescore', pending: 'Saving and rescoring…' },
}: {
  visible: boolean;
  pending?: boolean;
  onDiscard: () => void;
  onSave: () => void;
  /** The side effect saving has, long and short. Defaults to the rescore every profile page has. */
  note?: { long: string; short: string } | null;
  saveLabel?: { idle: string; pending: string };
}) {
  if (!visible) return null;

  return (
    <div
      role="region"
      aria-label="Unsaved changes"
      className={cx(
        'fixed inset-x-0 bottom-0 z-30 flex justify-center px-3',
        'pb-[calc(12px+env(safe-area-inset-bottom))]',
      )}
    >
      <div
        className={cx(
          'flex w-full max-w-2xl flex-wrap items-center gap-2 rounded-[13px] border border-border',
          'bg-surface px-3 py-2.5 shadow-[0_12px_34px_rgba(60,40,20,.18)]',
          // The only entrance animation in the app, and it is skipped for
          // anyone who asked for less movement.
          'motion-safe:animate-[savebar_220ms_ease-out]',
        )}
      >
        <p className="m-0 min-w-0 flex-1 text-[12.5px] leading-[1.4]">
          <span className="font-semibold">Unsaved changes</span>
          {note ? (
            <span className="text-muted">
              {' '}
              <span className="hidden sm:inline">· {note.long}</span>
              <span className="sm:hidden">· {note.short}</span>
            </span>
          ) : null}
        </p>
        <div className="flex shrink-0 gap-2">
          <Button variant="secondary" size="sm" onClick={onDiscard} disabled={pending}>
            Discard
          </Button>
          <Button size="sm" onClick={onSave} disabled={pending}>
            <span className="hidden sm:inline">{pending ? saveLabel.pending : saveLabel.idle}</span>
            <span className="sm:hidden">{pending ? 'Saving…' : 'Save'}</span>
          </Button>
        </div>
      </div>
    </div>
  );
}
