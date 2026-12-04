'use client';

import { useEffect, useId, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { addJobByHand, type AddJobInput } from '@/app/feed/actions';
import { feedPath, statusForChoice } from '@/lib/ext/protocol';
import { Alert, Button, Input, Label, cx } from '@/components/ui';

type Stage = AddJobInput['stage'];

const EMPTY = { title: '', company: '', location: '', url: '', description: '' };

/**
 * Add a job by hand: one Weavio can't read, or one heard about somewhere
 * other than a posting page. Opens a form in a native <dialog> (focus trap and
 * Escape from the platform, as ConfirmDialog does). The job is saved privately,
 * scored, and put on the tracker at Saved or Applied.
 *
 * `after`: from the Feed, open the job where it now sits; from the Tracker,
 * stay and refresh so its card shows.
 */
export function AddJobButton({
  defaultStage = 'saved',
  after = 'open',
}: {
  defaultStage?: Stage;
  after?: 'open' | 'refresh';
}) {
  const [open, setOpen] = useState(false);
  const [fields, setFields] = useState(EMPTY);
  const [stage, setStage] = useState<Stage>(defaultStage);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const router = useRouter();
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const id = useId();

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
      if (!pending) setOpen(false);
    };
    el.addEventListener('cancel', onNativeCancel);
    return () => el.removeEventListener('cancel', onNativeCancel);
  }, [pending]);

  function start() {
    setFields(EMPTY);
    setStage(defaultStage);
    setError(null);
    setOpen(true);
  }

  function set(key: keyof typeof EMPTY) {
    return (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      setFields((f) => ({ ...f, [key]: event.target.value }));
  }

  function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    startTransition(async () => {
      const result = await addJobByHand({ ...fields, stage });
      if (result.error !== null) {
        setError(result.error);
        return;
      }
      setOpen(false);
      if (after === 'open') router.push(feedPath(result.jobId, statusForChoice(stage)));
      else router.refresh();
    });
  }

  return (
    <>
      <Button variant="secondary" size="sm" onClick={start}>
        Add a job
      </Button>
      <dialog
        ref={ref}
        aria-labelledby={titleId}
        className={cx(
          'm-auto w-[min(32rem,calc(100vw-2rem))] rounded-2xl border border-border bg-surface p-0 text-foreground',
          'shadow-[0_20px_50px_-20px_rgba(42,35,32,0.45)]',
          'backdrop:bg-foreground/40 backdrop:backdrop-blur-[2px]',
        )}
        onClick={(event) => {
          if (event.target === ref.current && !pending) setOpen(false);
        }}
      >
        <form className="p-5" onSubmit={submit}>
          <h2 id={titleId} className="text-base font-semibold">
            Add a job
          </h2>
          <p className="mt-1 mb-4 text-sm text-muted">
            For a job Weavio can&rsquo;t read, or one you heard about somewhere else. Only you see it.
          </p>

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
          </div>

          <div className="mt-3">
            <Label htmlFor={`${id}-description`}>Description (optional)</Label>
            <textarea
              id={`${id}-description`}
              value={fields.description}
              onChange={set('description')}
              rows={6}
              placeholder="Paste the job description for a better match score."
              className="w-full resize-y rounded-xl border border-border bg-surface px-3 py-2 text-sm outline-none focus:border-accent focus:ring-1 focus:ring-accent"
            />
          </div>

          <fieldset className="mt-3">
            <legend className="mb-1.5 text-sm font-medium">Put it on your tracker as</legend>
            <div className="inline-flex rounded-xl border border-border p-0.5">
              {(['saved', 'applied'] as const).map((value) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={stage === value}
                  onClick={() => setStage(value)}
                  className={cx(
                    'rounded-[10px] px-3.5 py-1.5 text-sm font-semibold transition',
                    stage === value ? 'bg-accent-soft text-accent-dark' : 'text-muted hover:text-foreground',
                  )}
                >
                  {value === 'saved' ? 'Saved' : 'Applied'}
                </button>
              ))}
            </div>
          </fieldset>

          {error ? (
            <div className="mt-4">
              <Alert tone="error">{error}</Alert>
            </div>
          ) : null}

          <div className="mt-5 flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setOpen(false)} disabled={pending}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending}>
              {pending ? 'Adding…' : 'Add job'}
            </Button>
          </div>
        </form>
      </dialog>
    </>
  );
}
