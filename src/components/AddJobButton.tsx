'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { addJobByHand } from '@/app/feed/actions';
import { feedPath, statusForChoice } from '@/lib/ext/protocol';
import { Button } from '@/components/ui';
import { EMPTY_JOB_FIELDS, JobDialog, type JobDialogStage } from '@/components/JobDialog';

/**
 * Add a job by hand: one Weavio can't read, or one heard about somewhere
 * other than a posting page. The job is saved privately, scored, and put on
 * the tracker at Saved or Applied.
 *
 * `after`: from the Feed, open the job where it now sits; from the Tracker,
 * stay and refresh so its card shows.
 */
export function AddJobButton({
  defaultStage = 'saved',
  after = 'open',
}: {
  defaultStage?: JobDialogStage;
  after?: 'open' | 'refresh';
}) {
  const [open, setOpen] = useState(false);
  // A fresh object each opening, so the form starts empty every time.
  const [initial, setInitial] = useState(EMPTY_JOB_FIELDS);
  const [stage, setStage] = useState<JobDialogStage>(defaultStage);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const router = useRouter();

  function start() {
    setInitial({ ...EMPTY_JOB_FIELDS });
    setStage(defaultStage);
    setError(null);
    setOpen(true);
  }

  return (
    <>
      <Button variant="secondary" size="sm" onClick={start}>
        Add a job
      </Button>
      <JobDialog
        open={open}
        heading="Add a job"
        intro="For a job Weavio can’t read, or one you heard about somewhere else. Only you see it."
        initial={initial}
        stage={{ value: stage, onChange: setStage }}
        submitLabel="Add job"
        pendingLabel="Adding…"
        pending={pending}
        error={error}
        onClose={() => setOpen(false)}
        onSubmit={(fields) => {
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
        }}
      />
    </>
  );
}
