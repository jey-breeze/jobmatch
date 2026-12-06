import { fetchMe, tailorResume } from './api';
import { API_BASE, connectWindowUrl } from './config';
import { connectInWindow } from './connect-window';
import { handleExternalMessage } from './messages';
import { MSG_CONNECT_WINDOW } from '../../src/lib/ext/protocol';
import { getToken, setToken } from './storage';
import { MSG_TAILOR_START, runTailor, tailorKey, type TailorJob, type TailorStartMessage } from './tailor-jobs';

/**
 * Background service worker. Two jobs:
 *
 * - One-click connect: the Weavio site's /extension/connect page sends the new
 *   token here (the popup is closed by then, so it can't receive it). Chrome
 *   only delivers messages from origins listed in the manifest's
 *   `externally_connectable`, and handleExternalMessage checks the origin again.
 * - Tailoring: the panel asks for a tailored resume and the worker runs it, so
 *   the minute it takes survives the panel closing (tailor-jobs.ts).
 */

const ORIGIN = new URL(API_BASE).origin;

// Chrome and Edge: the toolbar icon opens the side panel, which stays open as
// the user moves between tabs. Set on every worker start, since Chrome keeps
// it but a fresh install needs it once. Firefox has no sidePanel and keeps its
// popup.
if (chrome.sidePanel?.setPanelBehavior) {
  chrome.sidePanel
    .setPanelBehavior({ openPanelOnActionClick: true })
    .catch((error: unknown) => console.error('[weave] side panel behavior', error));
}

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

// ---------------------------------------------------------------- Firefox connect

// Firefox: the popup asks, and this runs the sign-in window, since the popup
// closes as soon as the window opens. The token lands in storage, and the
// popup shows Connected the next time it opens (or at once, if it's open).
// `chrome.identity` exists only where the manifest asks for it (Firefox).
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  const m = message as { type?: unknown } | null;
  if (sender.id !== chrome.runtime.id || m?.type !== MSG_CONNECT_WINDOW || !chrome.identity) return false;
  const release = keepAlive();
  void connectInWindow({
    connectUrl: connectWindowUrl(chrome.identity.getRedirectURL()),
    launch: (url) => chrome.identity.launchWebAuthFlow({ url, interactive: true }),
    verify: (token) => fetchMe(API_BASE, token),
    store: setToken,
  })
    .then((result) => {
      if (!result.ok) console.error('[weave] connect window', result.error);
      sendResponse(result);
    })
    .finally(release);
  return true;
});

// ---------------------------------------------------------------- tailoring

/**
 * Chrome stops an idle extension worker after 30 s, and a pending fetch
 * doesn't count as activity. An extension API call does, so ping one while a
 * tailor is in flight.
 */
function keepAlive(): () => void {
  const timer = setInterval(() => void chrome.runtime.getPlatformInfo(), 20_000);
  return () => clearInterval(timer);
}

async function readJob(jobId: string): Promise<TailorJob | null> {
  const stored = await chrome.storage.session.get(tailorKey(jobId));
  return (stored[tailorKey(jobId)] as TailorJob | undefined) ?? null;
}

async function writeJob(jobId: string, job: TailorJob): Promise<void> {
  await chrome.storage.session.set({ [tailorKey(jobId)]: job });
}

function isTailorStart(message: unknown): message is TailorStartMessage {
  const m = message as Partial<TailorStartMessage> | null;
  return (
    m?.type === MSG_TAILOR_START &&
    typeof m.jobId === 'string' &&
    (m.format === 'pdf' || m.format === 'docx') &&
    (m.mode === 'polish' || m.mode === 'rewrite')
  );
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  // Only this extension's own pages (the panel or popup) may start a tailor.
  if (sender.id !== chrome.runtime.id || !isTailorStart(message)) return false;

  const { jobId, format, mode } = message;
  const release = keepAlive();
  void runTailor(
    { jobId, format, mode },
    {
      token: getToken,
      tailor: (token, request) => tailorResume(API_BASE, token, request),
      read: readJob,
      write: writeJob,
      now: Date.now,
    },
  )
    .then((started) => sendResponse({ ok: true, started }))
    .catch((error: unknown) => {
      console.error('[weave] tailor failed', error);
      void writeJob(jobId, {
        status: 'failed',
        format,
        mode,
        code: 'server',
        message: 'Weavio had a problem tailoring your resume. Try again in a moment.',
      });
      sendResponse({ ok: false });
    })
    .finally(release);
  return true;
});
