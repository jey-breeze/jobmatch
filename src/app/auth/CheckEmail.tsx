'use client';

import { useEffect, useRef, useState } from 'react';
import { cx } from '@/components/ui';

/**
 * Shared by every link path (sign-in link, signup link, password reset). Echoes
 * the address back so a typo is caught, states the validity window, and offers
 * a way back with the email intact. Resend appears only after 30s — soon enough
 * to help, late enough that it isn't the first thing tried.
 */
export function CheckEmail({
  email,
  validityLabel,
  linkLabel = 'sign-in link',
  onBack,
  onResend,
}: {
  email: string;
  /** e.g. "valid for one hour" (magic link) or "valid for 24 hours" (confirm). */
  validityLabel: string;
  /** The noun for what we sent: "sign-in link", "reset link", etc. */
  linkLabel?: string;
  onBack: () => void;
  onResend: () => void;
}) {
  const [canResend, setCanResend] = useState(false);
  const [resent, setResent] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    heading.current?.focus();
    const t = setTimeout(() => setCanResend(true), 30_000);
    return () => clearTimeout(t);
  }, []);

  return (
    <div className="text-center">
      <div className="mx-auto mb-3 mt-1 grid h-11 w-11 place-items-center rounded-full bg-success/15">
        <span
          aria-hidden="true"
          className="mt-[-3px] h-[19px] w-3 rotate-[40deg] border-b-[3px] border-r-[3px] border-[var(--success)]"
        />
      </div>
      <h2 ref={heading} tabIndex={-1} className="m-0 text-[15px] font-bold outline-none">
        Check your email
      </h2>
      <p className="mx-auto mt-1 mb-4 text-[13px] leading-[1.55] text-muted">
        We sent a {linkLabel} to <span className="font-semibold text-foreground">{email}</span>.
        <br />
        It&rsquo;s {validityLabel}.
      </p>
      <button
        type="button"
        onClick={onBack}
        className="rounded px-1 text-[13px] font-semibold text-accent-dark hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
      >
        Wrong address? Go back
      </button>

      {canResend ? (
        <div className="mt-3.5 border-t border-dashed border-border pt-3 text-[11.5px] text-muted">
          Didn&rsquo;t get it?{' '}
          <button
            type="button"
            onClick={() => {
              onResend();
              setResent(true);
            }}
            className={cx(
              'font-semibold text-accent-dark hover:underline',
              resent && 'pointer-events-none opacity-60',
            )}
          >
            {resent ? 'Sent again' : 'Send again'}
          </button>
        </div>
      ) : null}
    </div>
  );
}
