/**
 * Company discovery via Common Crawl (INGESTION-BUILD-SPEC §5).
 *
 * Nothing in the repo *finds* companies; the resolver only guesses a slug from a
 * name you already have. Discovery is the inverse: harvest confirmed-valid ATS
 * board slugs off the open web by querying the Common Crawl CDX index for each
 * ATS host and extracting the company slug from the URLs.
 *
 * Must run where network egress is open (GitHub Actions), not a restricted env.
 */

import type { PoliteFetcher } from '../fetch';

/** ATS platforms we can discover + validate + ingest through existing adapters. */
export type DiscoverablePlatform = 'greenhouse' | 'lever' | 'ashby';

interface HostSpec {
  platform: DiscoverablePlatform;
  host: string;
  /** Path segments that are never a company slug. */
  reserved: Set<string>;
}

export const ATS_HOSTS: HostSpec[] = [
  { platform: 'greenhouse', host: 'boards.greenhouse.io', reserved: new Set(['embed', 'job_board']) },
  { platform: 'greenhouse', host: 'job-boards.greenhouse.io', reserved: new Set(['embed', 'job_board']) },
  { platform: 'lever', host: 'jobs.lever.co', reserved: new Set([]) },
  { platform: 'ashby', host: 'jobs.ashbyhq.com', reserved: new Set(['embed']) },
];

/**
 * Extract the company slug from an ATS board URL. Pure — unit-tested.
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

// Standard web-root files Common Crawl indexes on every host (robots.txt,
// favicon.ico, ...) that pass the identifier check below but are never a
// company slug. Caught one for real: a "lever" candidate named literally
// "robots.txt" got validated against Lever's live API and predictably 503'd
// — wasting a throttled request and getting recorded as a dead company. No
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

interface CdxOptions {
  /** Max URLs to pull per host in a single pass. */
  limitPerHost?: number;
  /** Override the crawl id; defaults to the latest. */
  crawlId?: string;
}

/** Latest Common Crawl index id, e.g. "CC-MAIN-2026-30". */
export async function latestCrawlId(fetcher: PoliteFetcher): Promise<string> {
  const res = await fetcher.fetch('https://index.commoncrawl.org/collinfo.json');
  if (!res.ok) throw new Error(`collinfo.json failed: ${res.status}`);
  const collections = (await res.json()) as Array<{ id: string }>;
  if (!Array.isArray(collections) || collections.length === 0) {
    throw new Error('collinfo.json: no collections');
  }
  return collections[0].id; // newest first
}

/**
 * Query the CDX index for one host and return the distinct slugs found. The CDX
 * endpoint streams one JSON object per line (`output=json&fl=url`).
 */
export async function discoverHostSlugs(
  fetcher: PoliteFetcher,
  spec: HostSpec,
  crawlId: string,
  limitPerHost: number,
): Promise<Set<string>> {
  const url =
    `https://index.commoncrawl.org/${crawlId}-index` +
    `?url=${encodeURIComponent(`${spec.host}/*`)}&output=json&fl=url&limit=${limitPerHost}`;

  const res = await fetcher.fetch(url);
  if (res.status === 404) return new Set(); // host absent from this crawl
  if (!res.ok) throw new Error(`CDX ${spec.host} failed: ${res.status}`);

  const text = await res.text();
  const slugs = new Set<string>();
  for (const line of text.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      const record = JSON.parse(trimmed) as { url?: string };
      if (!record.url) continue;
      const slug = extractSlug(record.url, spec.reserved);
      if (slug) slugs.add(slug);
    } catch {
      // Skip malformed CDX lines rather than aborting the whole host.
    }
  }
  return slugs;
}

export interface DiscoveredSlug {
  platform: DiscoverablePlatform;
  slug: string;
}

/** Discover slugs across all ATS hosts (or a subset). */
export async function discoverSlugs(
  fetcher: PoliteFetcher,
  opts: CdxOptions & { platforms?: DiscoverablePlatform[] } = {},
): Promise<DiscoveredSlug[]> {
  const limitPerHost = opts.limitPerHost ?? 1000;
  const crawlId = opts.crawlId ?? (await latestCrawlId(fetcher));
  const hosts = opts.platforms
    ? ATS_HOSTS.filter((h) => opts.platforms!.includes(h.platform))
    : ATS_HOSTS;

  const seen = new Set<string>(); // platform:slug
  const out: DiscoveredSlug[] = [];
  for (const spec of hosts) {
    // Common Crawl's CDX endpoint is flaky (frequent 504s). A single host's
    // failure must not abort the whole run — warn, skip it, keep the slugs from
    // the hosts that did answer. A later run picks up the skipped host.
    let slugs: Set<string>;
    try {
      slugs = await discoverHostSlugs(fetcher, spec, crawlId, limitPerHost);
    } catch (err) {
      console.warn(
        `[discover] skipping ${spec.host}: ${err instanceof Error ? err.message : String(err)}`,
      );
      continue;
    }
    for (const slug of slugs) {
      const key = `${spec.platform}:${slug}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ platform: spec.platform, slug });
    }
  }
  return out;
}
