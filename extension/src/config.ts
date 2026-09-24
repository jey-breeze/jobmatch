// Injected by build.mjs (esbuild `define`): the Weave origin this build talks to.
declare const __WEAVE_API_BASE__: string;

export const API_BASE: string = __WEAVE_API_BASE__;

/** The privacy policy, which covers the extension. */
export const PRIVACY_URL = `${API_BASE}/privacy`;

/** Where the user mints a token by hand (the paste fallback). */
export const SETTINGS_URL = `${API_BASE}/settings/extension`;

/** One-click connect page; `ext` tells the page which extension to message. */
export function connectUrl(extensionId: string): string {
  return `${API_BASE}/extension/connect?ext=${encodeURIComponent(extensionId)}`;
}
