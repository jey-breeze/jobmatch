/**
 * Facts the privacy policy (src/app/privacy/page.tsx) states that aren't in
 * the code. Change them here.
 */

/** Who runs Weave, as the policy names them. */
export const OPERATORS = 'Jesse Briggs and James Boatman';

/** When the policy last changed; update it with any change to the page. */
export const PRIVACY_UPDATED = 'September 24, 2026';

/**
 * Where privacy requests go: the `PRIVACY_CONTACT_EMAIL` environment variable,
 * so it can be set in Vercel without a code change. Until it is set, the page
 * says the address is still to come; set it before listing the extension in
 * any store, which requires a way to reach you.
 */
export function privacyContactEmail(): string | null {
  return process.env.PRIVACY_CONTACT_EMAIL?.trim() || null;
}
