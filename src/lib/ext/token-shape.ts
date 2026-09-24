/**
 * The shape of a browser extension token, with no Node or browser APIs, so the
 * server and the extension share one definition. The extension bundles this
 * file directly to reject a mistyped token before calling the API; minting and
 * hashing (which need Node's crypto) live in token.ts.
 *
 * A token is `wv_ext_` followed by 32 random bytes in base64url (43 chars).
 */

export const TOKEN_PREFIX = 'wv_ext_';
const TOKEN_PATTERN = /^wv_ext_[A-Za-z0-9_-]{43}$/;

/** Whether a string has the shape of an extension token. */
export function isTokenShaped(token: string): boolean {
  return TOKEN_PATTERN.test(token);
}
