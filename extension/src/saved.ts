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

const key = (url: string) => `saved:${url}`;

export async function recallSaved(url: string): Promise<CaptureSaved | null> {
  const stored = await chrome.storage.session.get(key(url));
  const value = stored[key(url)] as CaptureSaved | undefined;
  return value && value.ok === true && typeof value.jobId === 'string' ? value : null;
}

export async function rememberSaved(url: string, saved: CaptureSaved): Promise<void> {
  await chrome.storage.session.set({ [key(url)]: saved });
}
