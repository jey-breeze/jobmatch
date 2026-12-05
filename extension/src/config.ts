// Injected by build.mjs (esbuild `define`): the Weavio origin this build talks
// to, and the browser family it's built for.
declare const __WEAVE_API_BASE__: string;
declare const __WEAVE_BROWSER__: 'chrome' | 'firefox';

export const API_BASE: string = __WEAVE_API_BASE__;

/**
 * How one-click connect reaches the extension. Chrome and Edge: the Weavio
 * page messages it (externally_connectable). Firefox has no such thing, so
 * the connect page runs in Firefox's sign-in window and hands the token back
 * through the add-on's redirect address (connect-window.ts). Pasting a token
 * stays as Firefox's fallback.
 */
export const CONNECT_IN_WINDOW: boolean = __WEAVE_BROWSER__ === 'firefox';

/**
 * Chrome and Edge show Weavio in the side panel, which stays open across tabs
 * and follows the page in front of the user. Firefox keeps the toolbar popup,
 * which reads the page once, when it opens.
 */
export const IN_SIDE_PANEL: boolean = __WEAVE_BROWSER__ !== 'firefox';

/** The privacy policy, which covers the extension. */
export const PRIVACY_URL = `${API_BASE}/privacy`;

/** Where the user mints a token by hand (the paste fallback). */
export const SETTINGS_URL = `${API_BASE}/settings/extension`;

/** Firefox: the connect page, told where to send the token (this add-on's redirect address). */
export function connectWindowUrl(redirectUri: string): string {
  return `${API_BASE}/extension/connect?redirect_uri=${encodeURIComponent(redirectUri)}`;
}

/** One-click connect page; `ext` tells the page which extension to message. */
export function connectUrl(extensionId: string): string {
  return `${API_BASE}/extension/connect?ext=${encodeURIComponent(extensionId)}`;
}
