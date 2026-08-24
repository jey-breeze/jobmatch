'use client';

import { useState, useTransition } from 'react';
import { CheckEmail } from '../auth/CheckEmail';
import { Spinner } from '../login/LoginForm';
import { requestPasswordReset } from './actions';
import type { AuthError } from '../auth/errors';

/**
 * Request a reset link. Reuses the shared check-your-email view on success, so
 * a reset feels like the sign-in link, not a different kind of thing.
 */
export function ResetRequestForm() {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<AuthError | null>(null);
  const [isPending, startTransition] = useTransition();

  function submit() {
    setError(null);
    startTransition(async () => {
      const res = await requestPasswordReset(email);
      if (res.error) setError(res.error);
      else setSent(true);
    });
  }

  if (sent) {
    return (
      <CheckEmail
        email={email}
        linkLabel="reset link"
        validityLabel="valid for one hour"
        onBack={() => setSent(false)}
        onResend={() => startTransition(() => requestPasswordReset(email).then(() => {}))}
      />
    );
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      aria-busy={isPending}
    >
      <h1 className="m-0 text-[19px] font-bold">Reset your password</h1>
      <p className="mt-1 mb-5 text-[13px] text-muted">
        We&rsquo;ll email you a link to set a new one.
      </p>

      {error ? (
        <div role="alert" className="mb-[15px] rounded-[10px] bg-bad-bg px-[13px] py-2.5 text-[13px] leading-[1.5] text-bad-ink">
          {error.message}
        </div>
      ) : null}

      <div className="mb-[15px]">
        <label htmlFor="reset-email" className="mb-1.5 block text-[13px] font-semibold">
          Email
        </label>
        <input
          id="reset-email"
          type="email"
          inputMode="email"
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="you@example.com"
          className="w-full rounded-[10px] border border-border-strong bg-surface px-[13px] py-[11px] text-[14.5px] outline-none transition focus-visible:border-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        />
      </div>

      <button
        type="submit"
        disabled={isPending}
        className="flex w-full items-center justify-center gap-2 rounded-[11px] bg-accent-dark py-[13px] text-[15px] font-bold text-accent-fg transition hover:brightness-105 disabled:opacity-85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
      >
        {isPending ? (
          <>
            <Spinner />
            Sending…
          </>
        ) : (
          'Email me a reset link'
        )}
      </button>
    </form>
  );
}
