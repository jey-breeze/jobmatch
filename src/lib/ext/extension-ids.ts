/**
 * The extension IDs the Weavio site will hand a token to during one-click
 * connect. This allowlist is the security boundary for that flow: the connect
 * page creates a token for the signed-in user, and it must only ever reach
 * Weavio's own extension — never another extension that also listens for
 * messages from this site.
 *
 * The two built-in IDs are pinned by the public keys in extension/keys.json
 * (production build and dev build, so both can be installed side by side).
 * A test checks they still match those keys. A Chrome Web Store listing gets
 * its own ID; add it through WEAVE_EXTENSION_IDS (comma-separated) rather than
 * editing this file.
 */

export const PINNED_EXTENSION_IDS = {
  prod: 'cejfhagfdkomokknhgplodbhckcfgbgp',
  dev: 'eogdgcmkkomgjglhmokcpgiibocnooke',
} as const;

/** Chrome extension IDs are 32 letters a–p. */
const EXTENSION_ID = /^[a-p]{32}$/;

export function isExtensionId(value: string): boolean {
  return EXTENSION_ID.test(value);
}

/** Pinned IDs plus any extra well-formed IDs from the environment, de-duplicated. */
export function allowedExtensionIds(extra: string | undefined = process.env.WEAVE_EXTENSION_IDS): string[] {
  const ids: string[] = [PINNED_EXTENSION_IDS.prod, PINNED_EXTENSION_IDS.dev];
  for (const raw of (extra ?? '').split(',')) {
    const id = raw.trim();
    if (isExtensionId(id) && !ids.includes(id)) ids.push(id);
  }
  return ids;
}
