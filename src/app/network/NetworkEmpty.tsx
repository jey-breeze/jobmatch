'use client';

import { useState } from 'react';
import { ContactAvatar } from './ContactAvatar';
import { FollowUpChip } from './FollowUpChip';

/**
 * Day one. The quick-add stays live above this (the page renders it either
 * way); this is the dashed panel that explains why the list is worth starting.
 * "See an example contact" reveals a sample row inline — display only, never
 * written to the database — so a first-time user can see the shape of a filled
 * row before they have one.
 */
export function NetworkEmpty() {
  const [showExample, setShowExample] = useState(false);

  return (
    <div className="rounded-[13px] border border-dashed border-border-strong bg-surface/50 px-6 py-8 text-center">
      <p className="m-0 text-[15.5px] font-bold">Start with one person</p>
      <p className="mx-auto mt-1.5 mb-4 max-w-[400px] text-[13px] leading-[1.55] text-muted">
        A recruiter who messaged you, a former teammate, someone you met at an event.{' '}
        <span className="font-semibold text-foreground">
          Referred candidates are hired at several times the rate of cold applicants
        </span>{' '}
        — this list is where those referrals come from.
      </p>

      {showExample ? (
        <div className="mx-auto mt-4 max-w-[440px] text-left">
          <p className="m-0 mb-1.5 px-1 text-[11px] font-semibold uppercase tracking-wide text-muted">
            Example — not saved
          </p>
          <div className="flex items-center gap-3 rounded-[11px] border border-border bg-surface px-[13px] py-2.5">
            <ContactAvatar name="Dana Kessler" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[14px] font-semibold">Dana Kessler</span>
              <span className="block truncate text-[12.5px] text-muted">Recruiter · Ramp</span>
            </span>
            <span className="hidden shrink-0 text-[11.5px] tabular-nums text-muted sm:block">
              last touch 12d ago
            </span>
            <FollowUpChip state="overdue" label="Overdue 3d" />
          </div>
          <button
            type="button"
            onClick={() => setShowExample(false)}
            className="mt-2 text-[12px] font-medium text-muted underline hover:text-foreground"
          >
            Hide example
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setShowExample(true)}
          className="rounded-[9px] border border-border-strong bg-surface px-4 py-2 text-[13px] font-semibold transition hover:bg-background focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
        >
          See an example contact
        </button>
      )}
    </div>
  );
}
