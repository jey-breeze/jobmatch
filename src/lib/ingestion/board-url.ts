/**
 * The employer's board behind an ATS URL: `(platform, slug)`, the key a
 * `companies` row and a global job source are built from.
 *
 * Shared by discovery (worker/registry/discover.ts reads slugs off Common
 * Crawl URLs) and the extension capture path (a captured posting names its
 * employer's board, extension plan Step 1.7). Pure, no I/O.
 */

/** ATS platforms with an ingestion adapter, a validator, and a promotion path. */
export type BoardPlatform = 'greenhouse' | 'lever' | 'ashby' | 'workday';

interface BoardHost {
  platform: Exclude<BoardPlatform, 'workday'>;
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

// ---------------------------------------------------------------- workday

/** `<tenant>.wd<N>.myworkdayjobs.com`, the host of every Workday careers site. */
const WORKDAY_HOST = /^([a-z0-9][a-z0-9-]*)\.(wd\d{1,3})\.myworkdayjobs\.com$/;
const LOCALE = /^[a-z]{2}(-[a-z]{2})?$/i;
const WORKDAY_SITE = /^[A-Za-z0-9][A-Za-z0-9_.-]*$/;

export interface WorkdaySite {
  /** e.g. `nvidia.wd5.myworkdayjobs.com` */
  host: string;
  tenant: string;
  /** e.g. `wd5`: which Workday data center; part of the board's identity. */
  wd: string;
  /** The site id as the URL spells it; Workday matches it case-insensitively. */
  site: string;
  /** Path segments after the site: `job/<location>/<id>`, `details/<id>`, ... */
  rest: string[];
}

/**
 * The Workday careers site any URL on it belongs to: its search page, a
 * posting (`/job/...`, `/details/...`), or an apply page, with or without a
 * locale prefix (`/en-US/`). https only. Null for anything else.
 */
export function workdaySiteFromUrl(rawUrl: string): WorkdaySite | null {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:') return null;
  const host = WORKDAY_HOST.exec(url.hostname.toLowerCase());
  if (!host) return null;

  const segments = url.pathname.split('/').filter(Boolean);
  if (segments.length && LOCALE.test(segments[0])) segments.shift();
  const [site, ...rest] = segments;
  if (!site || !WORKDAY_SITE.test(site)) return null;
  return { host: url.hostname.toLowerCase(), tenant: host[1], wd: host[2], site, rest };
}

/** A Workday board's key in `companies` / `board_candidates`: `tenant/wdN/site`, lowercased. */
export function workdayBoardSlug(site: Pick<WorkdaySite, 'tenant' | 'wd' | 'site'>): string {
  return `${site.tenant}/${site.wd}/${site.site}`.toLowerCase();
}

/** Back from a board slug to the site's address, for the adapter config and the validator. */
export function workdaySiteFromSlug(slug: string): { tenant: string; wd: string; site: string; siteUrl: string } | null {
  const m = /^([a-z0-9][a-z0-9-]*)\/(wd\d{1,3})\/([a-z0-9][a-z0-9_.-]*)$/.exec(slug);
  if (!m) return null;
  const [, tenant, wd, site] = m;
  return { tenant, wd, site, siteUrl: `https://${tenant}.${wd}.myworkdayjobs.com/${site}` };
}

// ---------------------------------------------------------------- any board

/** The board a posting URL belongs to, or null when it isn't on a known board host. */
export function boardFromUrl(rawUrl: string): { platform: BoardPlatform; slug: string } | null {
  const workday = workdaySiteFromUrl(rawUrl);
  if (workday) return { platform: 'workday', slug: workdayBoardSlug(workday) };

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
