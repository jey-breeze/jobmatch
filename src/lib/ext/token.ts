import { createHash, randomBytes } from 'node:crypto';

/**
 * Browser extension tokens: format, hashing, and header parsing. Pure — no
 * database access — so it is unit-tested directly. The lookup that turns a
 * token into a user lives in auth.ts.
 *
 * A token is `wv_ext_` followed by 32 random bytes in base64url (43 chars).
 * The prefix makes a leaked token recognizable (and greppable by secret
 * scanners) and lets the parser reject anything that is obviously not one
 * before touching the database.
 */

export const TOKEN_PREFIX = 'wv_ext_';
const TOKEN_PATTERN = /^wv_ext_[A-Za-z0-9_-]{43}$/;

/** Mint a new random token. Shown to the user once; only its hash is stored. */
export function generateToken(): string {
  return TOKEN_PREFIX + randomBytes(32).toString('base64url');
}

/** The value stored in `extension_tokens.token_hash`. */
export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/** Whether a string has the shape of an extension token. */
export function isTokenShaped(token: string): boolean {
  return TOKEN_PATTERN.test(token);
}

/**
 * The token from an `Authorization: Bearer <token>` header, or null when the
 * header is missing, is not a bearer header, or does not carry a well-formed
 * extension token.
 */
export function parseBearer(header: string | null | undefined): string | null {
  if (!header) return null;
  const match = /^Bearer\s+(\S+)\s*$/i.exec(header);
  if (!match) return null;
  return isTokenShaped(match[1]) ? match[1] : null;
}
