import type { CaptureSaved } from '../../src/lib/ext/protocol';

/**
 * What was saved from each page this browser session, keyed by the page URL.
 *
 * The popup closes whenever the user clicks back into the page, which is
 * exactly what they do between saving a job and applying to it. Remembering
 * the result means reopening the popup on that posting shows it saved, with
 * its score and tracker buttons, instead of offering Save again.
 *
 * `chrome.storage.session`: in memory, cleared when the browser closes, never
 * synced. The server stays the source of truth; this only avoids a round trip.
 */

/**
 * The posting a page belongs to. Many boards put the application form at the
 * posting's URL plus `/apply` (Lever, Workday) or `/application` (Ashby), and
 * that's where the tailored resume is needed, so those count as the same
 * posting. The fragment never matters.
 */
export function pageKey(url: string): string {
  try {
    const u = new URL(url);
    u.hash = '';
    const segments = u.pathname.split('/').filter(Boolean);
    const at = segments.findIndex((s) => /^(apply|application)$/i.test(s));
    if (at > 0) segments.length = at;
    u.pathname = `/${segments.join('/')}`;
    return u.toString();
  } catch {
    return url;
  }
}

const key = (url: string) => `saved:${pageKey(url)}`;

export async function recallSaved(url: string): Promise<CaptureSaved | null> {
  const stored = await chrome.storage.session.get(key(url));
  const value = stored[key(url)] as CaptureSaved | undefined;
  return value && value.ok === true && typeof value.jobId === 'string' ? value : null;
}

export async function rememberSaved(url: string, saved: CaptureSaved): Promise<void> {
  await chrome.storage.session.set({ [key(url)]: saved });
}
