'use client';

import { useState, useTransition } from 'react';
import { createClient } from '@/lib/supabase/client';

/**
 * "Continue with Google" for the login and signup cards.
 *
 * OAuth runs entirely in the browser: signInWithOAuth redirects to Google, and
 * Google returns to `/auth/callback`, which already exchanges the PKCE code for
 * a session (the same route magic links use). We pass `next` through so the
 * post-auth redirect lands where the email flows would have.
 */
export function GoogleButton({ next, label }: { next?: string; label: string }) {
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function signIn() {
    setError(null);
    startTransition(async () => {
      const supabase = createClient();
      const callback = new URL('/auth/callback', window.location.origin);
      if (next) callback.searchParams.set('next', next);

      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: callback.toString() },
      });

      // On success the browser is already navigating to Google, so this only
      // runs if the request itself failed to start.
      if (error) setError('Could not reach Google sign-in. Please try again.');
    });
  }

  return (
    <div>
      <button
        type="button"
        onClick={signIn}
        disabled={isPending}
        className="flex w-full items-center justify-center gap-2.5 rounded-[11px] border border-border-strong bg-surface py-[12px] text-[14.5px] font-semibold text-foreground transition hover:bg-background disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
      >
        {isPending ? (
          <span
            aria-hidden="true"
            className="h-[15px] w-[15px] animate-[wspin_.8s_linear_infinite] rounded-full border-[2.5px] border-foreground/25 border-t-foreground/70"
          />
        ) : (
          <GoogleGlyph />
        )}
        {isPending ? 'Redirecting…' : label}
      </button>
      {error ? (
        <p role="alert" className="mt-2 text-center text-[12.5px] text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/** The Google "G", official four-color mark. */
function GoogleGlyph() {
  return (
    <svg width="17" height="17" viewBox="0 0 18 18" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M17.64 9.2c0-.64-.06-1.25-.16-1.84H9v3.48h4.84a4.14 4.14 0 0 1-1.8 2.72v2.26h2.92c1.7-1.57 2.68-3.88 2.68-6.62z"
      />
      <path
        fill="#34A853"
        d="M9 18c2.43 0 4.47-.8 5.96-2.18l-2.92-2.26c-.81.54-1.84.86-3.04.86-2.34 0-4.32-1.58-5.03-3.7H.96v2.33A9 9 0 0 0 9 18z"
      />
      <path
        fill="#FBBC05"
        d="M3.97 10.72a5.4 5.4 0 0 1 0-3.44V4.95H.96a9 9 0 0 0 0 8.1l3-2.33z"
      />
      <path
        fill="#EA4335"
        d="M9 3.58c1.32 0 2.5.45 3.44 1.35l2.58-2.58C13.47.9 11.43 0 9 0A9 9 0 0 0 .96 4.95l3 2.33C4.68 5.16 6.66 3.58 9 3.58z"
      />
    </svg>
  );
}
