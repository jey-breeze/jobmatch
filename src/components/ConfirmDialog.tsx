'use client';

import { useEffect, useId, useRef } from 'react';
import { Button, cx } from '@/components/ui';

/**
 * A modal confirmation for an action that cannot be undone.
 *
 * Built on the native `<dialog>` element rather than a div-and-portal, which
 * gives focus trapping, Escape-to-close, backdrop click semantics, and the
 * correct accessibility tree from the platform instead of from us. Hand-rolled
 * modals get the focus trap wrong; this one cannot.
 *
 * The confirm button states the action ("Start fresh"), never "OK" — someone
 * skimming a dialog reads the buttons and nothing else, so the buttons have to
 * carry the decision on their own.
 */
export function ConfirmDialog({
  open,
  title,
  body,
  confirmLabel,
  cancelLabel = 'Cancel',
  tone = 'danger',
  pending = false,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  body: React.ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  tone?: 'danger' | 'primary';
  /** Keeps the dialog up and the buttons disabled while the work runs. */
  pending?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const bodyId = useId();

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    if (!open && el.open) el.close();
  }, [open]);

  // Escape fires `cancel` on the element itself; route it through the same
  // handler as the button so the parent has one way to learn it was dismissed.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const onNativeCancel = (event: Event) => {
      event.preventDefault();
      if (!pending) onCancel();
    };
    el.addEventListener('cancel', onNativeCancel);
    return () => el.removeEventListener('cancel', onNativeCancel);
  }, [onCancel, pending]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      aria-describedby={bodyId}
      className={cx(
        // m-auto centers it: Tailwind's reset removes the browser's own margin.
        'm-auto w-[min(28rem,calc(100vw-2rem))] rounded-2xl border border-border bg-surface p-0 text-foreground',
        'shadow-[0_20px_50px_-20px_rgba(42,35,32,0.45)]',
        'backdrop:bg-foreground/40 backdrop:backdrop-blur-[2px]',
      )}
      onClick={(event) => {
        // A click on the dialog element itself is the backdrop; clicks on the
        // content stop at the inner div below.
        if (event.target === ref.current && !pending) onCancel();
      }}
    >
      <div className="p-5">
        <h2 id={titleId} className="text-base font-semibold">
          {title}
        </h2>
        <div id={bodyId} className="mt-2 text-sm text-muted">
          {body}
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="secondary" onClick={onCancel} disabled={pending}>
            {cancelLabel}
          </Button>
          <Button variant={tone === 'danger' ? 'danger' : 'primary'} onClick={onConfirm} disabled={pending}>
            {pending ? 'Working…' : confirmLabel}
          </Button>
        </div>
      </div>
    </dialog>
  );
}
