import type { PageJob } from '@/lib/ext/page-job';

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

/**
 * Reads a captured posting straight from a known ATS's public API instead of
 * from the page. The page can be misleading (Workday's split view carries the
 * search page's title and no structured data); the API returns exactly the
 * posting the URL names.
 *
 * A resolver never fetches anything itself. `requestFor` builds the API URL
 * from a fixed template on the ATS's own host, so a crafted page URL can't
 * point the server at an arbitrary address, and `resolveKnownAts` does the one
 * fetch with a timeout and no redirects.
 *
 * Adding an ATS: one file here with a `requestFor` and a `parse`, registered in
 * `RESOLVERS` (index.ts). No ATS-specific branching anywhere else.
 */
export interface CaptureResolver {
  name: string;
  /** The API request for this posting, or null when the URL isn't one of this ATS's postings. */
  requestFor(url: URL): string | null;
  /** The posting from the API's response, or null when it doesn't hold one. */
  parse(body: unknown, url: URL): PageJob | null;
}

/**
 * A path segment safe to place into a request template: no slashes, queries or
 * dot-segments, including percent-encoded ones a server might decode.
 */
export function isSafeSegment(segment: string | undefined): segment is string {
  return Boolean(
    segment &&
      /^[A-Za-z0-9_.~%-]+$/.test(segment) &&
      /[A-Za-z0-9]/.test(segment) &&
      !/%(2f|5c|2e)/i.test(segment),
  );
}

/** Locations as `interpretPage` formats them: "A", "A · B", or "A + 2 more". */
export function formatLocations(locations: (string | null | undefined)[]): string | null {
  const unique = [
    ...new Set(locations.map((l) => l?.replace(/\s+/g, ' ').trim()).filter((l): l is string => Boolean(l))),
  ];
  if (unique.length > 2) return `${unique[0]} + ${unique.length - 1} more`;
  return unique.length ? unique.join(' · ') : null;
}

/** `value` when it is an http(s) URL on an allowed host, otherwise `fallback`. */
export function sameSiteUrl(value: string | null | undefined, fallback: URL, allowHost: (host: string) => boolean) {
  if (value) {
    try {
      const url = new URL(value);
      if ((url.protocol === 'https:' || url.protocol === 'http:') && allowHost(url.hostname)) return url.toString();
    } catch {
      // Not a URL; the page's own URL stands.
    }
  }
  return fallback.toString();
}
