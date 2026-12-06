import type { FeedStatus, PlaceFit } from '@/lib/types';
import { parseCountry } from './country';
import { placeFit } from './place';

/**
 * The feed's location filter, shared by the feed and Home's queue so both
 * hide the same jobs.
 *
 * Only the inbox is filtered. A job someone saved, applied to or passed on
 * stays where they put it, wherever it is.
 */

export interface PlacePrefs {
  /** profile.locations, as chosen. */
  locations: readonly string[];
  /** profile.remote_modes. */
  remoteModes: readonly string[];
  /** The country they're searching in, or null when nothing says. */
  country: string | null;
}

/** The country from their first location that names one, else their resume's. */
export function placePrefs(
  locations: readonly string[] | null | undefined,
  remoteModes: readonly string[] | null | undefined,
  resumeLocation: string | null | undefined = null,
): PlacePrefs {
  const locs = locations ?? [];
  let country: string | null = null;
  for (const l of locs) {
    country = parseCountry(l);
    if (country) break;
  }
  return { locations: locs, remoteModes: remoteModes ?? [], country: country ?? parseCountry(resumeLocation ?? null) };
}

/** Where a job stands against the user's places. Same rules as the score's location factor. */
export function jobPlaceFit(job: { location: string | null; remote_mode: string | null }, prefs: PlacePrefs): PlaceFit {
  const jobCountry = parseCountry(job.location);
  const abroad = prefs.country !== null && jobCountry !== null && jobCountry !== prefs.country;
  return placeFit({
    location: job.location,
    remoteMode: job.remote_mode,
    wanted: prefs.locations,
    remoteModes: prefs.remoteModes,
    abroad,
  });
}

/** Whether a job is hidden from the inbox: pending, and somewhere they didn't choose. */
export function hiddenByPlace(status: FeedStatus | string, fit: PlaceFit, showAll: boolean): boolean {
  return !showAll && status === 'pending' && fit === 'outside';
}

/**
 * Same places and work modes, ignoring order and case. Saving the profile
 * scores jobs in the new places only when these changed.
 */
export function samePlaces(
  before: { locations: readonly string[]; remote_modes: readonly string[] } | null,
  after: { locations: readonly string[]; remote_modes: readonly string[] },
): boolean {
  if (!before) return false;
  const key = (xs: readonly string[]) => [...xs].map((x) => x.trim().toLowerCase()).sort().join('|');
  return key(before.locations) === key(after.locations) && key(before.remote_modes) === key(after.remote_modes);
}
