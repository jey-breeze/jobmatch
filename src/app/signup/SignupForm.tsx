'use client';

import { useRef, useState, useTransition } from 'react';
import { cx } from '@/components/ui';
import { PasswordField } from '../auth/PasswordField';
import { CheckEmail } from '../auth/CheckEmail';
import { GoogleButton } from '../auth/GoogleButton';
import { Spinner } from '../login/LoginForm';
import { sendSignInLink } from '../login/actions';
import { signUpWithPassword } from './actions';
import type { AuthError } from '../auth/errors';

const MIN_LENGTH = 8;

/**
 * Create account. Two fields, no confirm-password (Show/Hide is the check), and
 * a length-only password rule with a phrase nudge — NIST 800-63B Rev 4 forbids
 * composition rules and strength meters, and this follows it. The email-link
 * path reuses the same magic-link send the login card uses.
 */
export function SignupForm({ next }: { next?: string }) {
  const [mode, setMode] = useState<'password' | 'link'>('password');
  const [sent, setSent] = useState(false);
  const [sentKind, setSentKind] = useState<'link' | 'confirm'>('link');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<AuthError | null>(null);
  const [isPending, startTransition] = useTransition();
  const emailRef = useRef<HTMLInputElement>(null);

  const longEnough = password.length >= MIN_LENGTH;

  function submit() {
    setError(null);
    startTransition(async () => {
      if (mode === 'link') {
        const res = await sendSignInLink(email, next);
        if (res.error) setError(res.error);
        else {
          setSentKind('link');
          setSent(true);
        }
        return;
      }
      const res = await signUpWithPassword(email, password, next);
      if (res.error) setError(res.error);
      else if (res.needsConfirmation) {
        setSentKind('confirm');
        setSent(true);
      }
      // Otherwise the action redirected.
    });
  }

  if (sent) {
    return (
      <CheckEmail
        email={email}
        validityLabel={sentKind === 'confirm' ? 'valid for 24 hours' : 'valid for one hour'}
        onBack={() => setSent(false)}
        onResend={() =>
          startTransition(() =>
            (sentKind === 'confirm'
              ? signUpWithPassword(email, password, next)
              : sendSignInLink(email, next)
            ).then(() => {}),
          )
        }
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
      <h1 className="m-0 text-[19px] font-bold">Create your account</h1>
      <p className="mt-1 mb-5 text-[13px] text-muted">
        {mode === 'link'
          ? "We'll email you a link — skip the password entirely."
          : 'Two fields. The good stuff starts on the next screen.'}
      </p>

      <GoogleButton next={next} label="Sign up with Google" />
      <div className="my-4 flex items-center gap-3 text-[12px] text-muted" aria-hidden="true">
        <span className="h-px flex-1 bg-border" />
        or
        <span className="h-px flex-1 bg-border" />
      </div>

      {error ? (
        <div role="alert" className="mb-[15px] rounded-[10px] bg-bad-bg px-[13px] py-2.5 text-[13px] leading-[1.5] text-bad-ink">
          {error.message}
        </div>
      ) : null}

      <div className="mb-[15px]">
        <label htmlFor="signup-email" className="mb-1.5 block text-[13px] font-semibold">
          Email
        </label>
        <input
          id="signup-email"
          ref={emailRef}
          type="email"
          inputMode="email"
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="you@example.com"
          className="w-full rounded-[10px] border border-border-strong bg-surface px-[13px] py-[11px] text-[14.5px] outline-none transition focus-visible:border-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        />
      </div>

      <div
        className={cx(
          'grid transition-all duration-[180ms] ease-out motion-reduce:transition-none',
          mode === 'link' ? 'grid-rows-[0fr] opacity-0' : 'mb-[15px] grid-rows-[1fr] opacity-100',
        )}
      >
        <div className="overflow-hidden">
          <PasswordField
            value={password}
            onChange={setPassword}
            autoComplete="new-password"
            placeholder="At least 8 characters"
            label="Password"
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
      </div>

      <button
        type="submit"
        disabled={isPending}
        className="flex w-full items-center justify-center gap-2 rounded-[11px] bg-accent-dark py-[13px] text-[15px] font-bold text-accent-fg transition hover:brightness-105 disabled:opacity-85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
      >
        {isPending ? (
          <>
            <Spinner />
            {mode === 'link' ? 'Sending…' : 'Creating your account…'}
          </>
        ) : mode === 'link' ? (
          'Email me a sign-in link'
        ) : (
          'Create account'
        )}
      </button>

      <p className="mt-3 text-center text-[13px] text-muted">
        {mode === 'link' ? (
          <>
            Changed your mind?{' '}
            <button type="button" onClick={() => setMode('password')} className="font-semibold text-accent-dark hover:underline">
              Use a password
            </button>
          </>
        ) : (
          <>
            Or{' '}
            <button
              type="button"
              onClick={() => {
                setMode('link');
                emailRef.current?.focus();
              }}
              className="font-semibold text-accent-dark hover:underline"
            >
              sign up with an email link
            </button>{' '}
            — skip the password entirely.
          </>
        )}
      </p>
    </form>
  );
}
