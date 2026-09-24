import { createHash, randomBytes } from 'node:crypto';
import { TOKEN_PREFIX, isTokenShaped } from './token-shape';

/**
 * Browser extension tokens: minting, hashing, and header parsing. Pure — no
 * database access — so it is unit-tested directly. The lookup that turns a
 * token into a user lives in auth.ts; the format itself lives in
 * token-shape.ts so the extension can share it.
 *
 * The `wv_ext_` prefix makes a leaked token recognizable (and greppable by
 * secret scanners) and lets the parser reject anything that is obviously not
 * one before touching the database.
 */

export { TOKEN_PREFIX, isTokenShaped };

/** Mint a new random token. Shown to the user once; only its hash is stored. */
export function generateToken(): string {
  return TOKEN_PREFIX + randomBytes(32).toString('base64url');
}

/** The value stored in `extension_tokens.token_hash`. */
export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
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
