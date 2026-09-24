/**
 * Messages between the Weave site and the browser extension, for one-click
 * connect. The site's /extension/connect page sends these with
 * `chrome.runtime.sendMessage(extensionId, …)`; the extension's background
 * script answers them. No Node or browser APIs here, so both sides import it.
 *
 * The extension only accepts these from the Weave origin (its manifest's
 * `externally_connectable` plus an explicit origin check), and the site only
 * sends them to allowlisted extension IDs (extension-ids.ts).
 */

export const MSG_PING = 'weave:ping';
export const MSG_CONNECT = 'weave:connect';

export type ExtMessage = { type: typeof MSG_PING } | { type: typeof MSG_CONNECT; token: string };

export type PingResponse = { ok: true; version: string } | { ok: false; error: string };

export type ConnectError = 'origin' | 'malformed' | 'auth' | 'network' | 'server' | 'unknown';

export type ConnectResponse = { ok: true; email: string | null } | { ok: false; error: ConnectError };
