'use client';

import { useActionState } from 'react';
import { Button, cx } from '@/components/ui';
import { reuploadResume } from './actions';
import { initialResumeUploadState } from './form-state';

/**
 * The résumé on file, and the way to replace it.
 *
 * Three states, and the failed one is the reason this is a card rather than a
 * file input. A parse failure used to read as "your résumé is gone"; what
 * actually happens is the previous résumé stays active and keeps scoring your
 * feed. Saying so is the difference between a scare and a retry.
 */
export function ResumeFileCard({
  fileName,
  status,
  parseError,
}: {
  fileName: string | null;
  status: 'parsed' | 'pending' | 'failed' | null;
  parseError: string | null;
}) {
  const [state, formAction, uploading] = useActionState(
    reuploadResume,
    initialResumeUploadState,
  );

  const failed = status === 'failed';
  // An upload in flight outranks the stored status: the row still says
  // "parsed" from the last file while this one is being read.
  const reading = uploading || (!failed && status === 'pending');

  return (
    <div
      className={cx(
        'rounded-[11px] border bg-surface px-[15px] py-[13px]',
        failed
          ? 'border-bad-line shadow-[0_2px_8px_-4px_rgba(180,71,47,.35)]'
          : 'border-border shadow-[0_1px_2px_rgba(60,40,20,.05)]',
      )}
    >
      <div className="flex items-center gap-3">
        <DocumentGlyph failed={failed} />

        <div className="min-w-0 flex-1">
          <p className="m-0 truncate text-[13.5px] font-semibold">
            {fileName ?? 'No résumé on file'}
          </p>
          <p className="m-0 mt-0.5 flex items-center gap-1.5 text-[11.5px] text-muted">
            <span
              aria-hidden="true"
              className={cx(
                'h-1.5 w-1.5 shrink-0 rounded-full',
                failed ? 'bg-danger' : reading ? 'bg-muted motion-safe:animate-pulse' : 'bg-success',
              )}
            />
            <span className="min-w-0">
              {failed
                ? "Couldn't read this file — your previous résumé is still active"
                : reading
                  ? 'Reading your résumé…'
                  : status === 'parsed'
                    ? 'Parsed · your corrections survive re-uploads'
                    : 'Upload one to get your feed scored'}
            </span>
          </p>
        </div>

        <form action={formAction} className="shrink-0">
          <input
            id="resume-replace"
            type="file"
            name="resume"
            accept=".pdf,.doc,.docx"
            className="sr-only"
            onChange={(e) => e.currentTarget.form?.requestSubmit()}
          />
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={uploading}
            onClick={() => document.getElementById('resume-replace')?.click()}
          >
            {uploading ? 'Uploading…' : failed ? 'Try another file' : 'Replace'}
          </Button>
        </form>
      </div>

      {failed && parseError ? (
        <p className="m-0 mt-2 text-[11.5px] text-danger">{parseError}</p>
      ) : null}
      {state.error ? <p className="m-0 mt-2 text-[11.5px] text-danger">{state.error}</p> : null}
      {state.notice ? <p className="m-0 mt-2 text-[11.5px] text-success">{state.notice}</p> : null}
    </div>
  );
}

/** CSS only: no icon font, no emoji. A page with a folded corner and text lines. */
function DocumentGlyph({ failed }: { failed: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={cx(
        'relative grid h-11 w-9 shrink-0 grid-rows-3 gap-[3px] rounded-[3px] border bg-background px-1.5 py-2',
        failed ? 'border-bad-line' : 'border-border',
      )}
    >
      <span className="self-center rounded-full bg-border" style={{ height: 2 }} />
      <span className="self-center rounded-full bg-border" style={{ height: 2 }} />
      <span className="mr-2 self-center rounded-full bg-border" style={{ height: 2 }} />
    </span>
  );
}
