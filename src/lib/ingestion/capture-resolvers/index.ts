import type { PageJob } from '@/lib/ext/page-job';
import { adpResolver } from './adp';
import { ashbyResolver } from './ashby';
import { greenhouseResolver } from './greenhouse';
import type { CaptureResolver, FetchLike } from './resolver';
import { workdayResolver } from './workday';

export type { CaptureResolver, FetchLike } from './resolver';

/** Known ATSes whose postings are read from their API rather than the page. */
export const RESOLVERS: readonly CaptureResolver[] = [workdayResolver, greenhouseResolver, ashbyResolver, adpResolver];

/** One posting lookup; the page reading is the fallback, so don't wait long. */
const TIMEOUT_MS = 6000;

/**
 * The posting behind `pageUrl` from its ATS's API, or null when no resolver
 * claims the URL or the lookup fails. A failure is logged and never thrown: the
 * caller falls back to reading the page.
 */
export async function resolveKnownAts(
  pageUrl: string,
  fetchImpl: FetchLike = fetch,
): Promise<{ page: PageJob; resolver: string } | null> {
  let url: URL;
  try {
    url = new URL(pageUrl);
  } catch {
    return null;
  }

  for (const resolver of RESOLVERS) {
    const request = resolver.requestFor(url);
    if (!request) continue;
    try {
      const res = await fetchImpl(request, {
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(TIMEOUT_MS),
        // The request URL is built from a fixed template; a redirect would let
        // the ATS host send the server somewhere else.
        redirect: 'error',
      });
      if (!res.ok) {
        console.error(`[capture:${resolver.name}] ${res.status} from ${request}, reading the page instead`);
        return null;
      }
      const page = resolver.parse(await res.json(), url);
      if (!page) console.error(`[capture:${resolver.name}] unexpected response from ${request}, reading the page instead`);
      return page ? { page, resolver: resolver.name } : null;
    } catch (error) {
      console.error(`[capture:${resolver.name}] lookup failed for ${request}, reading the page instead`, error);
      return null;
    }
  }
  return null;
}
