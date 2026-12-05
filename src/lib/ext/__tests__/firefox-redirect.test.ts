import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import { FIREFOX_ADDON_ID, allowedRedirectUris, firefoxRedirectUri, isAllowedRedirect } from '../firefox-redirect';
import { redirectWithToken, tokenFromRedirect } from '../protocol';

describe('firefoxRedirectUri', () => {
  it('is the address Firefox gives the add-on: the sha1 of its id on extensions.allizom.org', () => {
    const uri = firefoxRedirectUri(FIREFOX_ADDON_ID);
    const sha1 = createHash('sha1').update(FIREFOX_ADDON_ID).digest('hex');
    expect(uri).toBe(`https://${sha1}.extensions.allizom.org/`);
    expect(uri).toMatch(/^https:\/\/[0-9a-f]{40}\.extensions\.allizom\.org\/$/);
  });

  it('matches the add-on id the Firefox build uses', () => {
    const build = readFileSync(new URL('../../../../extension/build.mjs', import.meta.url), 'utf8');
    expect(build).toContain(`const GECKO_ID = '${FIREFOX_ADDON_ID}';`);
  });
});

describe('isAllowedRedirect', () => {
  const ours = firefoxRedirectUri(FIREFOX_ADDON_ID);

  it("accepts only Weavio's own address, exactly", () => {
    expect(isAllowedRedirect(ours)).toBe(true);
    expect(isAllowedRedirect(firefoxRedirectUri('someone-else@example.com'))).toBe(false);
    expect(isAllowedRedirect(`${ours}extra`)).toBe(false);
    expect(isAllowedRedirect(ours.replace('https:', 'http:'))).toBe(false);
    expect(isAllowedRedirect(ours.replace(/\/$/, ''))).toBe(false);
    expect(isAllowedRedirect('https://evil.example/')).toBe(false);
    expect(isAllowedRedirect(undefined)).toBe(false);
  });

  it('adds extra add-on ids from the environment', () => {
    const extra = allowedRedirectUris(' test@example.com ,');
    expect(extra).toContain(firefoxRedirectUri('test@example.com'));
    expect(extra).toContain(ours);
  });
});

describe('the token in the redirect', () => {
  it('round-trips through the fragment', () => {
    const url = redirectWithToken('https://abc.extensions.allizom.org/', 'wv_ext_a+b/c=');
    expect(url.startsWith('https://abc.extensions.allizom.org/#token=')).toBe(true);
    expect(tokenFromRedirect(url)).toBe('wv_ext_a+b/c=');
  });

  it('finds nothing in an address without one', () => {
    expect(tokenFromRedirect('https://abc.extensions.allizom.org/')).toBeNull();
    expect(tokenFromRedirect('https://abc.extensions.allizom.org/#token=')).toBeNull();
    expect(tokenFromRedirect('not a url')).toBeNull();
    expect(tokenFromRedirect(undefined)).toBeNull();
  });
});
