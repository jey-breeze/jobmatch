'use client';

import { useActionState } from 'react';
import { Alert, Button } from '@/components/ui';
import { reuploadResume } from './actions';
import { initialResumeUploadState } from './form-state';

export function ReuploadForm() {
  const [state, formAction, pending] = useActionState(reuploadResume, initialResumeUploadState);

  return (
    <form action={formAction} className="flex flex-col gap-3">
      <div>
        <label className="mb-1.5 block text-sm font-medium">Re-upload resume</label>
        <input
          type="file"
          name="resume"
          accept=".pdf,.doc,.docx"
          className="block w-full text-sm text-muted file:mr-3 file:rounded-lg file:border file:border-border file:bg-surface file:px-3 file:py-1.5 file:text-sm file:font-medium hover:file:bg-background"
        />
      </div>
      {state.error ? <Alert tone="error">{state.error}</Alert> : null}
      {state.notice ? <Alert tone="success">{state.notice}</Alert> : null}
      <Button type="submit" variant="secondary" disabled={pending} className="self-start">
        {pending ? 'Uploading…' : 'Re-upload'}
      </Button>
    </form>
  );
}
