import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PINNED_EXTENSION_IDS, allowedExtensionIds, isExtensionId } from '../extension-ids';

/** Chrome's ID derivation: first 16 bytes of SHA-256(public key DER), hex mapped 0-f → a-p. */
function idFromKey(base64Der: string): string {
  const hex = createHash('sha256').update(Buffer.from(base64Der, 'base64')).digest('hex').slice(0, 32);
  return [...hex].map((c) => String.fromCharCode(97 + parseInt(c, 16))).join('');
}

describe('pinned extension IDs', () => {
  it('match the public keys the extension build pins them with', () => {
    const keys = JSON.parse(readFileSync(new URL('../../../../extension/keys.json', import.meta.url), 'utf8'));
    expect(idFromKey(keys.prod.key)).toBe(PINNED_EXTENSION_IDS.prod);
    expect(idFromKey(keys.dev.key)).toBe(PINNED_EXTENSION_IDS.dev);
    expect(keys.prod.id).toBe(PINNED_EXTENSION_IDS.prod);
    expect(keys.dev.id).toBe(PINNED_EXTENSION_IDS.dev);
  });
});

describe('allowedExtensionIds', () => {
  it('always includes the pinned prod and dev IDs', () => {
    expect(allowedExtensionIds('')).toEqual([PINNED_EXTENSION_IDS.prod, PINNED_EXTENSION_IDS.dev]);
    expect(allowedExtensionIds(undefined)).toEqual([PINNED_EXTENSION_IDS.prod, PINNED_EXTENSION_IDS.dev]);
  });

  it('adds well-formed extra IDs once and ignores junk', () => {
    const extra = 'abcdefghijklmnopabcdefghijklmnop';
    expect(allowedExtensionIds(` ${extra}, not-an-id, ${extra}, ${PINNED_EXTENSION_IDS.prod}`)).toEqual([
      PINNED_EXTENSION_IDS.prod,
      PINNED_EXTENSION_IDS.dev,
      extra,
    ]);
  });
});

describe('isExtensionId', () => {
  it('accepts 32 letters a-p only', () => {
    expect(isExtensionId(PINNED_EXTENSION_IDS.prod)).toBe(true);
    expect(isExtensionId('abcdefghijklmnopabcdefghijklmnoq')).toBe(false); // q is out of range
    expect(isExtensionId('abc')).toBe(false);
  });
});
