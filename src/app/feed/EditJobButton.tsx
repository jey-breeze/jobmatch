'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { EMPTY_JOB_FIELDS, JobDialog, type JobDialogFields } from '@/components/JobDialog';
import { editMyJob, getEditableJob } from './actions';
import { formatSalary } from './format';

/**
 * Edit details, on a job the person saved from a page or added by hand. Loads
 * the job's current details when opened (the card doesn't carry the full
 * description), or says why it can't be edited: a job board's listing, or a
 * save someone else shares. Saving rescores the job; `onSaved` lets the card
 * read its details again.
 */
export function EditJobButton({ jobId, onSaved }: { jobId: string; onSaved?: () => void }) {
  const [open, setOpen] = useState(false);
  const [initial, setInitial] = useState<JobDialogFields>(EMPTY_JOB_FIELDS);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, startLoading] = useTransition();
  const [pending, startSaving] = useTransition();
  const router = useRouter();

  function start() {
    setNotice(null);
    setError(null);
    startLoading(async () => {
      const result = await getEditableJob(jobId);
      if (result.error !== null) {
        setNotice(result.error);
        return;
      }
      const { job } = result;
      const pay = formatSalary(job.salaryMin, job.salaryMax, job.salaryCurrency, job.salaryPeriod);
      setInitial({
        title: job.title,
        company: job.company,
        location: job.location ?? '',
        url: job.url,
        salary: pay === 'Not listed' ? '' : pay,
        description: job.description ?? '',
      });
      setOpen(true);
    });
  }

  return (
    <>
      <button
        type="button"
        onClick={start}
        disabled={loading}
        className="rounded-full border border-border px-2 py-[1px] text-[11.5px] font-semibold text-muted transition hover:border-accent hover:text-accent-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground disabled:opacity-60"
      >
        {loading ? 'Opening…' : 'Edit details'}
      </button>
      {notice ? (
        <span role="status" className="basis-full text-[12px] text-muted">
          {notice}
        </span>
      ) : null}
      <JobDialog
        open={open}
        heading="Edit details"
        intro="Change what Weavio has for this job. It’s scored again with your changes."
        initial={initial}
        submitLabel="Save changes"
        pendingLabel="Saving…"
        pending={pending}
        error={error}
        onClose={() => setOpen(false)}
        onSubmit={(fields) => {
          setError(null);
          startSaving(async () => {
            const result = await editMyJob(jobId, fields);
            if (result.error) {
              setError(result.error);
              return;
            }
            setOpen(false);
            onSaved?.();
            router.refresh();
          });
        }}
      />
    </>
  );
}
