'use client';

import { useRef, useState, useTransition, type FormEvent } from 'react';
import { Button, Field, Alert } from '@/components/ui';
import { uploadResume, type ResumeSummary } from '../actions';

export interface ResumeStepProps {
  activeResume: ResumeSummary | null;
}

function statusLabel(status: string): string {
  if (status === 'parsed') return 'parsed';
  if (status === 'failed') return 'uploaded — parsing failed';
  return 'processing';
}

/** Step 7 (optional): resume upload, extraction, and parsing. */
export function ResumeStep({ activeResume }: ResumeStepProps) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [current, setCurrent] = useState<ResumeSummary | null>(activeResume);
  const inputRef = useRef<HTMLInputElement>(null);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setNotice(null);
    const formData = new FormData(event.currentTarget);

    startTransition(async () => {
      const result = await uploadResume(formData);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setCurrent(result.resume);
      setNotice(result.warning ?? 'Resume uploaded and parsed.');
      if (inputRef.current) inputRef.current.value = '';
    });
  }

  return (
    <div>
      <Field
        label="Resume"
        help="Optional. PDF or DOCX, up to 10MB. We use it to fill in skills and experience — you can replace it anytime."
      >
        {current ? (
          <p className="mb-2 text-xs text-muted">
            Current: {current.file_name ?? 'resume'} — {statusLabel(current.parse_status)}
          </p>
        ) : null}
        <form onSubmit={handleSubmit} className="flex flex-wrap items-center gap-2">
          <input
            ref={inputRef}
            type="file"
            name="resume"
            accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
            className="text-sm"
          />
          <Button type="submit" variant="secondary" size="sm" disabled={pending}>
            {pending ? 'Uploading…' : 'Upload'}
          </Button>
        </form>
      </Field>
      {error ? <Alert tone="error">{error}</Alert> : null}
      {notice ? <Alert tone={notice.startsWith('Resume uploaded and parsed') ? 'success' : 'info'}>{notice}</Alert> : null}
    </div>
  );
}
