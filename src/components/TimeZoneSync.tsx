'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

// Kept in sync with TZ_COOKIE in @/lib/timezone (not imported — that module
// pulls in next/headers, which can't run in a client component).
const TZ_COOKIE = 'tz';

/**
 * Writes the browser's IANA timezone to a cookie so server components can
 * compute the user's local "today" (see @/lib/timezone). Refreshes once if the
 * cookie was missing or stale, so the first render corrects itself from the
 * UTC fallback. Renders nothing.
 */
export function TimeZoneSync() {
  const router = useRouter();

  useEffect(() => {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (!tz) return;

    const current = document.cookie
      .split('; ')
      .find((c) => c.startsWith(`${TZ_COOKIE}=`))
      ?.split('=')[1];

    if (decodeURIComponent(current ?? '') !== tz) {
      document.cookie = `${TZ_COOKIE}=${encodeURIComponent(tz)}; path=/; max-age=31536000; samesite=lax`;
      router.refresh();
    }
  }, [router]);

  return null;
}
