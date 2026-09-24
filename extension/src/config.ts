// Injected by build.mjs (esbuild `define`): the Weave origin this build talks to.
declare const __WEAVE_API_BASE__: string;

export const API_BASE: string = __WEAVE_API_BASE__;

/** Where the user mints a token. */
export const SETTINGS_URL = `${API_BASE}/settings/extension`;
