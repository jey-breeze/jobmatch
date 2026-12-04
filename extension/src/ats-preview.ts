import type { PageJob, RawPage } from '../../src/lib/ext/page-job';
import { RESOLVERS } from '../../src/lib/ingestion/capture-resolvers';
import { collectPage } from './collect';

/** How long the panel waits for the posting before showing the page as read. */
const TIMEOUT_MS = 6000;

/**
 * The posting as Weavio will save it, for job sites whose pages draw
 * themselves from their own data (ADP Workforce Now, Workday). Read as a page,
 * the panel showed whatever text was around the posting; Save already reads
 * the site's data instead (src/lib/ingestion/capture-resolvers), so the
 * preview now does the same, with the same resolvers.
 *
 * Only when the site's data lives on the page's own host: the request runs in
 * the page, which may read its own host and nothing else, and goes only to the
 * site the person is already on. Nothing is sent to Weavio before Save. The
 * request carries no cookies, so it reads only what the site shows everyone.
 *
 * Null when no resolver claims the page, the data is elsewhere, or the lookup
 * fails: the panel then shows the page as read, as before.
 */
export async function previewFromAts(
  tabId: number,
  pageUrl: string,
  run: (tabId: number, request: string) => Promise<unknown> = fetchInTab,
): Promise<PageJob | null> {
  let url: URL;
  try {
    url = new URL(pageUrl);
  } catch {
    return null;
  }
  for (const resolver of RESOLVERS) {
    const request = resolver.requestFor(url);
    if (!request) continue;
    if (new URL(request).origin !== url.origin) return null;
    try {
      const body = await run(tabId, request);
      return body == null ? null : resolver.parse(body, url);
    } catch {
      return null;
    }
  }
  return null;
}

async function fetchInTab(tabId: number, request: string): Promise<unknown> {
  const [result] = await chrome.scripting.executeScript({
    target: { tabId },
    func: fetchPosting,
    args: [request, TIMEOUT_MS],
  });
  return result?.result ?? null;
}

/**
 * Runs inside the page, via chrome.scripting.executeScript, so it must be
 * self-contained. The posting's JSON, or null.
 */
export async function fetchPosting(request: string, timeoutMs: number): Promise<unknown> {
  try {
    const res = await fetch(request, {
      credentials: 'omit',
      redirect: 'error',
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(timeoutMs),
    });
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}

/**
 * The page inside an embedded job-system frame (a Greenhouse or Ashby board
 * on an employer's careers site), read the way the panel reads any job page:
 * in the browser, from the frame itself. The extension may read it because the
 * frame is on a listed job site; the page around it says nothing about the
 * posting. No request goes anywhere.
 *
 * Clicking a job inside the board changes the page's address before the frame
 * has loaded the posting, and the panel reads on that address change. So the
 * frame is read again, a few times, until it holds a posting: its address
 * matches and it has a heading, job data or real text. Null when that never
 * happens or the frame can't be read; the panel then shows the page as read.
 */
export async function readEmbeddedFrame(
  tabId: number,
  frameUrl: string,
  collect: (tabId: number) => Promise<RawPage[]> = collectSubframes,
  { attempts = 8, delayMs = 400, wait = sleep }: { attempts?: number; delayMs?: number; wait?: (ms: number) => Promise<void> } = {},
): Promise<RawPage | null> {
  let want: URL;
  try {
    want = new URL(frameUrl);
  } catch {
    return null;
  }
  const isPosting = (read: RawPage): boolean => {
    try {
      const url = new URL(read.url);
      if (url.origin !== want.origin || url.pathname !== want.pathname) return false;
    } catch {
      return false;
    }
    return Boolean(read.h1) || read.jsonLd.length > 0 || read.mainText.trim().length >= 200;
  };
  for (let attempt = 0; attempt < attempts; attempt++) {
    if (attempt > 0) await wait(delayMs);
    let reads: RawPage[];
    try {
      reads = await collect(tabId);
    } catch {
      // Refused (the tab closed, or a page scripts can't run on): waiting won't change that.
      return null;
    }
    const found = reads.find(isPosting);
    if (found) return found;
  }
  return null;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Every readable frame below the top one. Frames the extension may not read are skipped. */
async function collectSubframes(tabId: number): Promise<RawPage[]> {
  const results = await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, func: collectPage });
  return results
    .filter((result) => result.frameId !== 0)
    .map((result) => result.result as RawPage | undefined)
    .filter((read): read is RawPage => read !== undefined && read !== null);
}
