// Injected by build.mjs (esbuild `define`): the Weavio origin this build talks
// to, and the browser family it's built for.
declare const __WEAVE_API_BASE__: string;
declare const __WEAVE_BROWSER__: 'chrome' | 'firefox';

export const API_BASE: string = __WEAVE_API_BASE__;

/**
 * One-click connect needs the Weavio page to message the extension
 * (externally_connectable), which Firefox doesn't offer, so there the popup
 * leads with pasting a token instead.
 */
export const ONE_CLICK_CONNECT: boolean = __WEAVE_BROWSER__ !== 'firefox';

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

/** One-click connect page; `ext` tells the page which extension to message. */
export function connectUrl(extensionId: string): string {
  return `${API_BASE}/extension/connect?ext=${encodeURIComponent(extensionId)}`;
}
