/**
 * Facts the privacy policy (src/app/privacy/page.tsx) and the extension's
 * install card state that aren't in the code. Change them here.
 */

/** Who runs Weave, as the policy names them. */
export const OPERATORS = 'Jesse Briggs and James Boatman';

/** When the policy last changed; update it with any change to the page. */
export const PRIVACY_UPDATED = 'September 25, 2026';

/**
 * Where privacy requests go: the `PRIVACY_CONTACT_EMAIL` environment variable,
 * so it can be set in Vercel without a code change. Until it is set, the page
 * says the address is still to come; set it before listing the extension in
 * any store, which requires a way to reach you.
 */
export function privacyContactEmail(): string | null {
  return process.env.PRIVACY_CONTACT_EMAIL?.trim() || null;
}

/**
 * The extension's Chrome Web Store listing: the `CHROME_WEB_STORE_URL`
 * environment variable, set once the listing exists (unlisted or public).
 * Until then Settings → Extension says the extension isn't in the store yet.
 */
export function chromeWebStoreUrl(): string | null {
  const url = process.env.CHROME_WEB_STORE_URL?.trim();
  return url && /^https:\/\/chromewebstore\.google\.com\//.test(url) ? url : null;
}

/**
 * The Microsoft Edge Add-ons listing (`EDGE_ADDONS_URL`). Optional: Edge also
 * installs from the Chrome Web Store, which Settings offers until this is set.
 */
export function edgeAddonsUrl(): string | null {
  const url = process.env.EDGE_ADDONS_URL?.trim();
  return url && /^https:\/\/microsoftedge\.microsoft\.com\/addons\//.test(url) ? url : null;
}

/** The Firefox Add-ons listing (`FIREFOX_ADDONS_URL`), set once it exists. */
export function firefoxAddonsUrl(): string | null {
  const url = process.env.FIREFOX_ADDONS_URL?.trim();
  return url && /^https:\/\/addons\.mozilla\.org\//.test(url) ? url : null;
}
