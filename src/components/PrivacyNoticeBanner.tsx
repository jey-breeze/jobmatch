'use client';

import Link from 'next/link';
import { useState, useTransition } from 'react';
import { dismissPrivacyNotice } from '@/app/privacy/actions';
import type { PrivacyNotice } from '@/lib/types';

/**
 * The in-app announcement of an upcoming privacy-policy change, shown on every
 * signed-in page until dismissed. AppShell renders it only when
 * PRIVACY_NOTICE is set and this user hasn't dismissed that notice.
 */
export function PrivacyNoticeBanner({ notice }: { notice: PrivacyNotice }) {
  const [hidden, setHidden] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  if (hidden) return null;

  function dismiss() {
    setError(null);
    startTransition(async () => {
      const res = await dismissPrivacyNotice(notice.id);
      if (res.error) setError(res.error);
      else setHidden(true);
    });
  }

  return (
    <div role="status" className="mb-5 rounded-xl border border-warn-line bg-warn-bg px-4 py-3 text-sm text-warn-ink">
      <div className="flex flex-wrap items-start gap-x-4 gap-y-2">
        <p className="min-w-0 flex-1">
          <span className="font-semibold">Our privacy policy changes on {notice.effective}.</span>{' '}
          {notice.summary}{' '}
          <Link href="/privacy" className="font-semibold underline underline-offset-2">
            Read the policy
          </Link>
        </p>
        <button
          type="button"
          onClick={dismiss}
          disabled={isPending}
          className="shrink-0 rounded-lg border border-warn-line bg-surface px-3 py-1 text-[13px] font-semibold text-foreground transition hover:bg-background disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          {isPending ? 'Saving…' : 'Got it'}
        </button>
      </div>
      {error ? (
        <p role="alert" className="mt-2 text-[12.5px] text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}
