import { fetchMe } from './api';
import { API_BASE } from './config';
import { handleExternalMessage } from './messages';
import { setToken } from './storage';

/**
 * Background service worker. Its only job for now is one-click connect: the
 * Weave site's /extension/connect page sends the new token here (the popup is
 * closed by then, so it can't receive it). Chrome only delivers messages from
 * origins listed in the manifest's `externally_connectable`, and
 * handleExternalMessage checks the origin again.
 */

const ORIGIN = new URL(API_BASE).origin;

chrome.runtime.onMessageExternal.addListener((message, sender, sendResponse) => {
  const senderOrigin = sender.origin ?? (sender.url ? new URL(sender.url).origin : undefined);
  void handleExternalMessage(message, senderOrigin, {
    origin: ORIGIN,
    version: chrome.runtime.getManifest().version,
    verify: (token) => fetchMe(API_BASE, token),
    store: setToken,
  }).then(sendResponse);
  // Keep the channel open for the async response.
  return true;
});
