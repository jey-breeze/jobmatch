'use client';

import { useState, useTransition } from 'react';
import { Alert } from '@/components/ui';
import { deleteMyAccount } from './actions';

/**
 * The delete-account form. Deleting is permanent, so it takes two deliberate
 * steps: open the form, then type the account's email to enable the button.
 */
export function DeleteAccount({ email }: { email: string }) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const matches = typed.trim().toLowerCase() === email.toLowerCase();

  function confirm() {
    setError(null);
    startTransition(async () => {
      // Success redirects (throws) and never returns here.
      const res = await deleteMyAccount(typed);
      if (res?.error) setError(res.error);
    });
  }

  return (
    <div className="rounded-[11px] border border-danger/30 bg-surface px-[15px] py-[13px] shadow-[0_1px_2px_rgba(60,40,20,.05)]">
      <h2 className="m-0 text-[14px] font-semibold">Delete your account</h2>
      <p className="m-0 mt-1 text-[12.5px] text-muted">
        Permanently deletes your account and everything in it: your profile, resume files, feed and
        scores, decisions, tracker, contacts, saved documents, interview practice, application details
        and extension tokens. Any browser connected with the extension stops working. This can&rsquo;t
        be undone.
      </p>

      {!open ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="mt-3 rounded-[9px] border border-danger/40 bg-surface px-3 py-1.5 text-[13px] font-semibold text-danger transition hover:bg-danger/10"
        >
          Delete my account…
        </button>
      ) : (
        <div className="mt-3 space-y-2.5">
          <label className="block">
            <span className="mb-1 block text-[12.5px] font-semibold">
              Type <span className="font-mono">{email}</span> to confirm
            </span>
            <input
              type="text"
              value={typed}
              autoComplete="off"
              spellCheck={false}
              onChange={(e) => {
                setTyped(e.target.value);
                setError(null);
              }}
              className="w-full rounded-[9px] border border-border bg-surface px-2.5 py-1.5 text-sm outline-none transition focus:border-danger"
            />
          </label>
          {error ? <Alert tone="error">{error}</Alert> : null}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={confirm}
              disabled={!matches || isPending}
              className="rounded-[9px] bg-danger px-3 py-1.5 text-[13px] font-semibold text-white transition disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isPending ? 'Deleting…' : 'Delete my account permanently'}
            </button>
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                setTyped('');
                setError(null);
              }}
              disabled={isPending}
              className="rounded-[9px] border border-border bg-surface px-3 py-1.5 text-[13px] font-semibold text-foreground transition"
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
