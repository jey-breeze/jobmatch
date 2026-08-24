'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { cx } from '@/components/ui';
import { PasswordField } from '../auth/PasswordField';
import { Spinner } from '../login/LoginForm';
import { setNewPassword } from './actions';
import type { AuthError } from '../auth/errors';

/**
 * Set a new password. Reached only through a valid reset link, which already
 * created the session. Same length-only rule as signup — no confirm field,
 * Show/Hide is the check.
 */
export function SetNewPasswordForm() {
  const router = useRouter();
  const [password, setPassword] = useState('');
  const [error, setError] = useState<AuthError | null>(null);
  const [done, setDone] = useState(false);
  const [isPending, startTransition] = useTransition();

  const longEnough = password.length >= 8;

  function submit() {
    setError(null);
    startTransition(async () => {
      const res = await setNewPassword(password);
      if (res.error) {
        setError(res.error);
        return;
      }
      setDone(true);
      router.replace('/home');
    });
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      aria-busy={isPending}
    >
      <h1 className="m-0 text-[19px] font-bold">Set a new password</h1>
      <p className="mt-1 mb-5 text-[13px] text-muted">Then you&rsquo;re back in.</p>

      {error ? (
        <div role="alert" className="mb-[15px] rounded-[10px] bg-bad-bg px-[13px] py-2.5 text-[13px] leading-[1.5] text-bad-ink">
          {error.message}
        </div>
      ) : null}

      <div className="mb-[15px]">
        <PasswordField
          value={password}
          onChange={setPassword}
          autoComplete="new-password"
          placeholder="At least 8 characters"
          label="New password"
        />
        <div className="mt-[7px] flex flex-wrap gap-x-3.5 gap-y-1 text-[12px]">
          <span className={cx('flex items-center gap-1.5', longEnough ? 'text-success' : 'text-muted')}>
            <span
              aria-hidden="true"
              className={cx('h-1.5 w-1.5 rounded-full', longEnough ? 'bg-success' : 'bg-border-strong')}
            />
            At least 8 characters
          </span>
          {longEnough ? null : (
            <span className="text-muted">Longer beats complicated — a short phrase works well.</span>
          )}
        </div>
      </div>

      <button
        type="submit"
        disabled={isPending || done}
        className="flex w-full items-center justify-center gap-2 rounded-[11px] bg-accent-dark py-[13px] text-[15px] font-bold text-accent-fg transition hover:brightness-105 disabled:opacity-85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
      >
        {isPending || done ? (
          <>
            <Spinner />
            Saving…
          </>
        ) : (
          'Save new password'
        )}
      </button>
    </form>
  );
}
