'use client';

import { useRef, useState, useTransition } from 'react';
import Link from 'next/link';
import { cx } from '@/components/ui';
import { PasswordField } from '../auth/PasswordField';
import { CheckEmail } from '../auth/CheckEmail';
import { GoogleButton } from '../auth/GoogleButton';
import { loginWithPassword, sendSignInLink } from './actions';
import type { AuthError } from '../auth/errors';

/**
 * Log in. One card, three modes it moves between without ever a new form:
 * password, sign-in link, and the check-your-email confirmation. The email
 * input is the same element throughout, so its value and focus survive a mode
 * change — retyping an address you just entered is the friction this avoids.
 */
export function LoginForm({ next, initialError }: { next?: string; initialError?: string }) {
  const [mode, setMode] = useState<'password' | 'link'>('password');
  const [sent, setSent] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<AuthError | null>(
    initialError ? { code: 'generic', message: initialError } : null,
  );
  const [isPending, startTransition] = useTransition();
  const emailRef = useRef<HTMLInputElement>(null);

  function submit() {
    setError(null);
    startTransition(async () => {
      if (mode === 'link') {
        const res = await sendSignInLink(email, next);
        if (res.error) setError(res.error);
        else setSent(true);
        return;
      }
      const res = await loginWithPassword(email, password, next);
      // Success redirects (throws) and never returns here.
      if (res?.error) setError(res.error);
    });
  }

  if (sent) {
    return (
      <CheckEmail
        email={email}
        validityLabel="valid for one hour"
        onBack={() => setSent(false)}
        onResend={() => startTransition(() => sendSignInLink(email, next).then(() => {}))}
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
      <h1 className="m-0 text-[19px] font-bold">Log in</h1>
      <p className="mt-1 mb-5 text-[13px] text-muted">
        {mode === 'link' ? "We'll email you a link — no password needed." : 'Welcome back.'}
      </p>

      <GoogleButton next={next} label="Continue with Google" />
      <div className="my-4 flex items-center gap-3 text-[12px] text-muted" aria-hidden="true">
        <span className="h-px flex-1 bg-border" />
        or
        <span className="h-px flex-1 bg-border" />
      </div>

      {error ? (
        <div
          role="alert"
          className="mb-[15px] rounded-[10px] bg-bad-bg px-[13px] py-2.5 text-[13px] leading-[1.5] text-bad-ink"
        >
          {error.code === 'invalid_credentials' ? (
            <>
              We don&rsquo;t recognize that email and password together.{' '}
              <Link href="/reset" className="font-semibold underline">
                Reset password
              </Link>{' '}
              or use a sign-in link below.
            </>
          ) : (
            error.message
          )}
        </div>
      ) : null}

      <div className="mb-[15px]">
        <label htmlFor="login-email" className="mb-1.5 block text-[13px] font-semibold">
          Email
        </label>
        <input
          id="login-email"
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

      {/* Password block collapses in link mode; the email above is untouched. */}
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
            autoComplete="current-password"
            placeholder="Your password"
            invalid={error?.code === 'invalid_credentials'}
            label="Password"
            labelRight={
              <Link href="/reset" className="text-[12px] font-semibold text-accent-dark hover:underline">
                Forgot?
              </Link>
            }
          />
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
            {mode === 'link' ? 'Sending…' : 'Logging in…'}
          </>
        ) : mode === 'link' ? (
          'Email me a sign-in link'
        ) : (
          'Log in'
        )}
      </button>

      <p className="mt-3 text-center text-[13px] text-muted">
        {mode === 'link' ? (
          <>
            Changed your mind?{' '}
            <button
              type="button"
              onClick={() => setMode('password')}
              className="font-semibold text-accent-dark hover:underline"
            >
              Use your password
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
              email me a sign-in link
            </button>{' '}
            — no password needed.
          </>
        )}
      </p>
    </form>
  );
}

/** CSS spinner — no icon font. */
export function Spinner() {
  return (
    <span
      aria-hidden="true"
      className="h-[15px] w-[15px] animate-[wspin_.8s_linear_infinite] rounded-full border-[2.5px] border-accent-fg/40 border-t-accent-fg"
    />
  );
}
