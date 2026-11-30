'use client';

import Link from 'next/link';
import { useState, useSyncExternalStore } from 'react';
import { DREAM_COMPANY_CAP } from '@/lib/types';

const DISMISSED_KEY = 'weave:dream-nudge-dismissed';

function readDismissed(): boolean {
  try {
    return window.localStorage.getItem(DISMISSED_KEY) === '1';
  } catch {
    // Storage blocked (private window, site data off): show the nudge.
    return false;
  }
}

const noSubscription = () => () => {};

/**
 * Suggests adding dream companies, from a few days after onboarding until
 * there's one (docs/DREAM-COMPANIES-PLAN.md). Not in onboarding, which stays
 * short. "Not now" hides it in this browser.
 */
export function DreamNudge() {
  const storedDismissal = useSyncExternalStore(noSubscription, readDismissed, () => true);
  const [dismissed, setDismissed] = useState(false);
  if (storedDismissal || dismissed) return null;

  function notNow() {
    setDismissed(true);
    try {
      window.localStorage.setItem(DISMISSED_KEY, '1');
    } catch {
      // Hidden for this visit only; nothing else to do.
    }
  }

  return (
    <section
      aria-label="Add dream companies"
      className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-[14px] border border-border bg-surface px-[18px] py-[14px]"
    >
      {/* Full width on a phone, so the buttons wrap below instead of squeezing the text. */}
      <div className="min-w-0 basis-full sm:basis-0 sm:flex-1">
        <h2 className="m-0 text-[15px] font-bold tracking-[-0.01em]">Any companies you&rsquo;d love to work for?</h2>
        <p className="m-0 mt-[3px] text-[13px] text-muted [text-wrap:pretty]">
          Add up to {DREAM_COMPANY_CAP}. When their jobs fit you, they go to the top of your feed, and Home
          tells you when they post something new.
        </p>
      </div>
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={notNow}
          className="rounded-[3px] text-[13px] font-semibold text-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
        >
          Not now
        </button>
        <Link
          href="/settings/profile#dream"
          className="rounded-[10px] bg-accent-strong px-[16px] py-[8px] text-[13.5px] font-semibold text-accent-fg transition-colors duration-140 hover:bg-accent-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
        >
          Add dream companies
        </Link>
      </div>
    </section>
  );
}
