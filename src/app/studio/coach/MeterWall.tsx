'use client';

import Link from 'next/link';
import type { EntitlementStatus } from '@/lib/entitlements/status';

/** Shown when the monthly practice cap is reached. Beta has nothing to buy. */
export function MeterWall({ status }: { status: EntitlementStatus }) {
  return (
    <div className="flex flex-col items-center justify-center gap-4 py-24 text-center">
      <p className="text-lg font-semibold text-foreground">You have used this month&rsquo;s practice sessions</p>
      <p className="max-w-sm text-sm text-muted">
        You have used this month&rsquo;s {status.limit} practice sessions.
        {status.resetsOn ? <> They reset on {status.resetsOn}.</> : null} During the beta there is
        nothing to buy; if you need more before then, tell Jesse.
      </p>
      <Link
        href="/tracker"
        className="rounded-md bg-accent px-4 py-2 text-sm font-semibold text-accent-fg hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
      >
        Back to tracker
      </Link>
    </div>
  );
}
