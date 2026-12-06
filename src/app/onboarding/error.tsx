'use client';

import { useEffect } from 'react';

/**
 * Recoverable error boundary for the onboarding segment.
 *
 * A failure in the resume upload action (a timeout, an oversized or unusual
 * file, or any uncaught server error) would otherwise fall through to Next's
 * bare "This page couldn't load" screen. This catches it and offers a way
 * forward instead, and logs the error digest so it can be matched to the
 * server logs.
 */
export default function OnboardingError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error('[onboarding] boundary caught:', error);
  }, [error]);

  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center gap-4 px-6 text-center">
      <p className="text-lg font-semibold text-foreground">Something went wrong on that step</p>
      <p className="max-w-sm text-sm text-muted">
        Your account is fine — nothing was lost. This can happen with a large or unusual resume
        file. Try again, or start over and paste your resume as text instead.
      </p>
      <div className="flex flex-wrap items-center justify-center gap-2.5">
        <button
          type="button"
          onClick={reset}
          className="rounded-xl bg-[linear-gradient(180deg,var(--accent-strong),var(--accent-dark))] px-5 py-2 text-sm font-bold text-accent-fg shadow-sm transition hover:brightness-105 active:translate-y-px focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
        >
          Try again
        </button>
        <a
          href="/onboarding"
          className="rounded-xl border border-border bg-surface px-4 py-2 text-[13px] font-semibold text-foreground transition hover:bg-background focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
        >
          Start over
        </a>
      </div>
      {error.digest ? (
        <p className="text-[11px] text-muted">Reference: {error.digest}</p>
      ) : null}
    </div>
  );
}
