import { cookies } from 'next/headers';

/** Cookie holding the browser's IANA timezone, set client-side by TimeZoneSync. */
export const TZ_COOKIE = 'tz';

/** True if `tz` is a resolvable IANA timezone name. */
export function isValidTimeZone(tz: string): boolean {
  if (!tz) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** Calendar date (YYYY-MM-DD) for `date` as seen in `timeZone`. */
export function localDate(date: Date, timeZone: string): string {
  // en-CA renders as ISO-style YYYY-MM-DD.
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

/** The user's timezone from the tz cookie, or 'UTC' when unknown/invalid. */
export async function getUserTimeZone(): Promise<string> {
  const tz = (await cookies()).get(TZ_COOKIE)?.value;
  return tz && isValidTimeZone(tz) ? tz : 'UTC';
}

/**
 * Today's calendar date (YYYY-MM-DD) in the user's local timezone — the
 * reference for "due today" / "overdue" and the default date on new entries.
 * Falls back to UTC on the very first visit before the tz cookie is set.
 */
export async function getLocalToday(): Promise<string> {
  return localDate(new Date(), await getUserTimeZone());
}

