'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { Alert, Button, Input, Label, cx } from '@/components/ui';

export interface JobDialogFields {
  title: string;
  company: string;
  location: string;
  url: string;
  salary: string;
  description: string;
}

export type JobDialogStage = 'saved' | 'applied';

export const EMPTY_JOB_FIELDS: JobDialogFields = {
  title: '',
  company: '',
  location: '',
  url: '',
  salary: '',
  description: '',
};

/**
 * A job's own fields in a native <dialog> (focus trap and Escape from the
 * platform, as ConfirmDialog does): adding a job by hand (AddJobButton) and
 * editing one already saved (EditJobButton). `stage` shows the Saved / Applied
 * choice, for adding only.
 */
export function JobDialog({
  open,
  heading,
  intro,
  initial,
  stage,
  submitLabel,
  pendingLabel,
  pending,
  error,
  onSubmit,
  onClose,
}: {
  open: boolean;
  heading: string;
  intro: string;
  initial: JobDialogFields;
  stage?: { value: JobDialogStage; onChange: (value: JobDialogStage) => void };
  submitLabel: string;
  pendingLabel: string;
  pending: boolean;
  error: string | null;
  onSubmit: (fields: JobDialogFields) => void;
  onClose: () => void;
}) {
  const [fields, setFields] = useState(initial);
  const ref = useRef<HTMLDialogElement>(null);
  const headingId = useId();
  const id = useId();

  // A new opening starts from the details it was opened with.
  const [openedWith, setOpenedWith] = useState(initial);
  if (open && openedWith !== initial) {
    setOpenedWith(initial);
    setFields(initial);
  }

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    if (!open && el.open) el.close();
  }, [open]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const onNativeCancel = (event: Event) => {
      event.preventDefault();
      if (!pending) onClose();
    };
    el.addEventListener('cancel', onNativeCancel);
    return () => el.removeEventListener('cancel', onNativeCancel);
  }, [onClose, pending]);

  function set(key: keyof JobDialogFields) {
    return (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      setFields((f) => ({ ...f, [key]: event.target.value }));
  }

  return (
    <dialog
      ref={ref}
      aria-labelledby={headingId}
      className={cx(
        'm-auto w-[min(32rem,calc(100vw-2rem))] rounded-2xl border border-border bg-surface p-0 text-foreground',
        'shadow-[0_20px_50px_-20px_rgba(42,35,32,0.45)]',
        'backdrop:bg-foreground/40 backdrop:backdrop-blur-[2px]',
      )}
      onClick={(event) => {
        if (event.target === ref.current && !pending) onClose();
      }}
    >
      <form
        className="p-5"
        onSubmit={(event) => {
          event.preventDefault();
          onSubmit(fields);
        }}
      >
        <h2 id={headingId} className="text-base font-semibold">
          {heading}
        </h2>
        <p className="mt-1 mb-4 text-sm text-muted">{intro}</p>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <Label htmlFor={`${id}-title`}>Job title</Label>
            <Input id={`${id}-title`} value={fields.title} onChange={set('title')} required autoComplete="off" />
          </div>
          <div>
            <Label htmlFor={`${id}-company`}>Company</Label>
            <Input id={`${id}-company`} value={fields.company} onChange={set('company')} required autoComplete="off" />
          </div>
          <div>
            <Label htmlFor={`${id}-location`}>Location</Label>
            <Input
              id={`${id}-location`}
              value={fields.location}
              onChange={set('location')}
              placeholder="City, region, or Remote"
              autoComplete="off"
            />
          </div>
          <div>
            <Label htmlFor={`${id}-salary`}>Salary (optional)</Label>
            <Input
              id={`${id}-salary`}
              value={fields.salary}
              onChange={set('salary')}
              placeholder="$120,000 – $150,000, or $40/hr"
              autoComplete="off"
            />
          </div>
        </div>

        <div className="mt-3">
          <Label htmlFor={`${id}-url`}>Link to the posting</Label>
          <Input
            id={`${id}-url`}
            type="url"
            value={fields.url}
            onChange={set('url')}
            placeholder="https://"
            required
            autoComplete="off"
          />
        </div>

        <div className="mt-3">
          <Label htmlFor={`${id}-description`}>Description (optional)</Label>
          <textarea
            id={`${id}-description`}
            value={fields.description}
            onChange={set('description')}
            rows={7}
            placeholder="Paste the job description for a better match score."
            className="w-full resize-y rounded-xl border border-border bg-surface px-3 py-2 text-sm outline-none focus:border-accent focus:ring-1 focus:ring-accent"
          />
        </div>

        {stage ? (
          <fieldset className="mt-3">
            <legend className="mb-1.5 text-sm font-medium">Put it on your tracker as</legend>
            <div className="inline-flex rounded-xl border border-border p-0.5">
              {(['saved', 'applied'] as const).map((value) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={stage.value === value}
                  onClick={() => stage.onChange(value)}
                  className={cx(
                    'rounded-[10px] px-3.5 py-1.5 text-sm font-semibold transition',
                    stage.value === value ? 'bg-accent-soft text-accent-dark' : 'text-muted hover:text-foreground',
                  )}
                >
                  {value === 'saved' ? 'Saved' : 'Applied'}
                </button>
              ))}
            </div>
          </fieldset>
        ) : null}

        {error ? (
          <div className="mt-4">
            <Alert tone="error">{error}</Alert>
          </div>
        ) : null}

        <div className="mt-5 flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button type="submit" disabled={pending}>
            {pending ? pendingLabel : submitLabel}
          </Button>
        </div>
      </form>
    </dialog>
  );
}
