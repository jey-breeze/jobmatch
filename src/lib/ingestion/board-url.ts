/**
 * The employer's board behind an ATS URL: `(platform, slug)`, the key a
 * `companies` row and a global job source are built from.
 *
 * Shared by discovery (worker/registry/discover.ts reads slugs off Common
 * Crawl URLs) and the extension capture path (a captured posting names its
 * employer's board, extension plan Step 1.7). Pure, no I/O.
 */

/** ATS platforms with an ingestion adapter, a validator, and a promotion path. */
export type BoardPlatform = 'greenhouse' | 'lever' | 'ashby';

interface BoardHost {
  platform: BoardPlatform;
  host: string;
  /** Path segments that are never a company slug. */
  reserved: Set<string>;
}

/** Hosts whose first path segment is the employer's board slug. */
export const BOARD_HOSTS: BoardHost[] = [
  { platform: 'greenhouse', host: 'boards.greenhouse.io', reserved: new Set(['embed', 'job_board']) },
  { platform: 'greenhouse', host: 'job-boards.greenhouse.io', reserved: new Set(['embed', 'job_board']) },
  { platform: 'ashby', host: 'jobs.ashbyhq.com', reserved: new Set(['embed']) },
  { platform: 'lever', host: 'jobs.lever.co', reserved: new Set() },
];

// Standard web-root files Common Crawl indexes on every host (robots.txt,
// favicon.ico, ...) that pass the identifier check below but are never a
// company slug. Caught one for real: a "lever" candidate named literally
// "robots.txt" got validated against Lever's live API and predictably 503'd,
// wasting a throttled request and getting recorded as a dead company. No
// real company slug ends in one of these extensions, so this is safe to
// reject unconditionally rather than needing a per-host reserved-word list.
const NON_SLUG_EXTENSION_RE = /\.(txt|xml|ico|json|png|jpe?g|gif|webp|svg|css|js|map|pdf|woff2?|ttf)$/;

function sanitizeSlug(slug: string): string | null {
  const s = slug.toLowerCase().trim();
  // Slugs are simple identifiers; reject anything with path/query noise.
  if (!/^[a-z0-9][a-z0-9._-]*$/.test(s)) return null;
  if (NON_SLUG_EXTENSION_RE.test(s)) return null;
  return s;
}

/**
 * Extract the company slug from an ATS board URL. Pure, unit-tested.
 *
 * Slug = first path segment after the host, skipping reserved segments. Handles
 * the Greenhouse `embed/job_board?for={slug}` shape, where the slug is in the
 * `for` query param rather than the path.
 */
export function extractSlug(rawUrl: string, reserved: Set<string>): string | null {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return null;
  }

  // Greenhouse embed form: /embed/job_board?for=stripe
  const forParam = url.searchParams.get('for');
  const segments = url.pathname.split('/').filter(Boolean);
  if (segments[0] && reserved.has(segments[0])) {
    return forParam ? sanitizeSlug(forParam) : null;
  }

  return segments[0] ? sanitizeSlug(segments[0]) : null;
}

/** The board a posting URL belongs to, or null when it isn't on a known board host. */
export function boardFromUrl(rawUrl: string): { platform: BoardPlatform; slug: string } | null {
  let host: string;
  try {
    host = new URL(rawUrl).hostname.toLowerCase();
  } catch {
    return null;
  }
  const spec = BOARD_HOSTS.find((h) => h.host === host);
  if (!spec) return null;
  const slug = extractSlug(rawUrl, spec.reserved);
  return slug ? { platform: spec.platform, slug } : null;
}
