/**
 * Facts the privacy policy (src/app/privacy/page.tsx) and the extension's
 * install card state that aren't in the code. Change them here.
 */

import type { PrivacyNotice } from './types';

/**
 * The policy promises that a change to what Weavio collects, or who it shares
 * it with, is announced in the app before it takes effect. To announce one:
 *
 * 1. Set this to the change, with a new `id`, and deploy. Every signed-in
 *    user sees a banner on each page until they dismiss it.
 * 2. Leave time before the effective date.
 * 3. Ship the change with the policy update and `PRIVACY_UPDATED`.
 * 4. Set this back to null once the date has passed.
 *
 * Null shows nothing. Example:
 * `{ id: '2026-12-analytics', effective: 'December 1, 2026', summary: 'Weavio will start counting page visits.' }`
 */
export const PRIVACY_NOTICE: PrivacyNotice | null = {
  id: '2026-11-extra-experience',
  effective: 'November 11, 2026',
  summary:
    "You'll be able to tell Weavio about experience that isn't on your résumé. If you do, Weavio keeps it with your account and sends it to Anthropic, the AI service that already reads your résumé, to match you with jobs and write tailored documents. Adding it is optional.",
};

/** The notice this user should see, or null when there is none or they dismissed it. */
export function noticeToShow(notice: PrivacyNotice | null, seenId: string | null): PrivacyNotice | null {
  return notice && notice.id !== seenId ? notice : null;
}

/** Who runs Weavio, as the policy names them. */
export const OPERATORS = 'Jesse Briggs and James Boatman';

/** When the policy last changed; update it with any change to the page. */
export const PRIVACY_UPDATED = 'November 24, 2026';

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
