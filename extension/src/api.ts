import { isTokenShaped } from '../../src/lib/ext/token-shape';

/**
 * Calls to the Weave extension API. No `chrome.*` here, so it is unit-tested
 * with a fake fetch; the popup supplies the real one.
 *
 * Requests send the bearer token and deliberately omit cookies: the extension
 * authenticates only as the token's user, never as whoever is signed in to the
 * Weave site in this browser.
 */

export type MeResult =
  | { kind: 'ok'; email: string | null; name: string | null }
  /** The pasted text isn't shaped like a token — caught before any request. */
  | { kind: 'malformed' }
  /** 401: the token is unknown or was revoked. */
  | { kind: 'auth' }
  /** The request never got a response (offline, DNS, blocked). */
  | { kind: 'network' }
  /** Any other failure on Weave's side. */
  | { kind: 'server' };

export async function fetchMe(
  apiBase: string,
  token: string,
  fetchImpl: typeof fetch = fetch,
): Promise<MeResult> {
  if (!isTokenShaped(token)) return { kind: 'malformed' };

  let res: Response;
  try {
    res = await fetchImpl(`${apiBase}/api/ext/me`, {
      headers: { Authorization: `Bearer ${token}` },
      credentials: 'omit',
    });
  } catch {
    return { kind: 'network' };
  }

  if (res.status === 401) return { kind: 'auth' };
  if (!res.ok) return { kind: 'server' };

  try {
    const body = (await res.json()) as { ok?: unknown; email?: unknown; name?: unknown };
    if (body.ok !== true) return { kind: 'server' };
    return {
      kind: 'ok',
      email: typeof body.email === 'string' ? body.email : null,
      name: typeof body.name === 'string' ? body.name : null,
    };
  } catch {
    return { kind: 'server' };
  }
}
