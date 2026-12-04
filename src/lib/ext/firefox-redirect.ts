import 'server-only';
import { createHash } from 'node:crypto';

/**
 * Where the connect page may send a token in Firefox (see protocol.ts,
 * "Firefox connect"). This allowlist is the security boundary for that flow,
 * the way extension-ids.ts is for Chrome: any Firefox extension can open the
 * connect page with its own redirect address, and only Weavio's may receive
 * a token.
 *
 * Firefox's `identity.getRedirectURL()` is
 * `https://<sha1 of the add-on id, hex>.extensions.allizom.org/`, so the
 * address follows from the add-on id, which is fixed for good once listed
 * (GECKO_ID in extension/build.mjs; a test checks the two match).
 */

export const FIREFOX_ADDON_ID = 'weave-extension@jey-breeze';

export function firefoxRedirectUri(addonId: string): string {
  return `https://${createHash('sha1').update(addonId, 'utf8').digest('hex')}.extensions.allizom.org/`;
}

/** Weavio's add-on, plus any extra ids from WEAVE_FIREFOX_ADDON_IDS (comma-separated). */
export function allowedRedirectUris(extra: string | undefined = process.env.WEAVE_FIREFOX_ADDON_IDS): string[] {
  const ids = [FIREFOX_ADDON_ID];
  for (const raw of (extra ?? '').split(',')) {
    const id = raw.trim();
    if (id && !ids.includes(id)) ids.push(id);
  }
  return ids.map(firefoxRedirectUri);
}

/** Only an exact match: no prefixes, paths, or look-alike hosts. */
export function isAllowedRedirect(uri: string | undefined, allowed: string[] = allowedRedirectUris()): boolean {
  return typeof uri === 'string' && allowed.includes(uri);
}
