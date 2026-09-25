import { describe, expect, it } from 'vitest';
import { browserLabel, installTarget, storeFor } from '../browser-label';

const UA = {
  chromeMac:
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0.0.0 Safari/537.36',
  edgeWin:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0.0.0 Safari/537.36 Edg/129.0.0.0',
  chromeOS:
    'Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0.0.0 Safari/537.36',
  firefoxLinux: 'Mozilla/5.0 (X11; Linux x86_64; rv:130.0) Gecko/20100101 Firefox/130.0',
  safariMac:
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15',
  chromeAndroid:
    'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0.0.0 Mobile Safari/537.36',
  safariIphone:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
};

describe('browserLabel', () => {
  it('names common browser and OS pairs', () => {
    expect(browserLabel(UA.chromeMac)).toBe('Chrome on macOS');
    expect(browserLabel(UA.edgeWin)).toBe('Edge on Windows');
    expect(browserLabel(UA.chromeOS)).toBe('Chrome on ChromeOS');
    expect(browserLabel(UA.firefoxLinux)).toBe('Firefox on Linux');
    expect(browserLabel(UA.safariMac)).toBe('Safari on macOS');
  });

  it('uses Brave’s marker, which its user agent hides', () => {
    expect(browserLabel(UA.chromeMac, true)).toBe('Brave on macOS');
  });

  it('falls back gracefully on an unknown agent', () => {
    expect(browserLabel('something else')).toBe('Browser');
  });
});

describe('installTarget', () => {
  it('sends Chromium browsers to the Chrome Web Store, and Edge to its own store', () => {
    expect(installTarget(UA.chromeMac)).toBe('chrome-web-store');
    expect(installTarget(UA.edgeWin)).toBe('edge');
  });

  it('knows the browsers the store does not serve', () => {
    expect(installTarget(UA.firefoxLinux)).toBe('firefox');
    expect(installTarget(UA.safariMac)).toBe('safari');
    expect(installTarget(UA.chromeAndroid)).toBe('mobile');
    expect(installTarget(UA.safariIphone)).toBe('mobile');
    expect(installTarget('curl/8.0')).toBe('unknown');
  });
});

describe('storeFor', () => {
  const CHROME = 'https://chromewebstore.google.com/detail/weave/abc';
  const EDGE = 'https://microsoftedge.microsoft.com/addons/detail/weave/xyz';
  const FIREFOX = 'https://addons.mozilla.org/firefox/addon/weave/';
  const all = { chrome: CHROME, edge: EDGE, firefox: FIREFOX };
  const none = { chrome: null, edge: null, firefox: null };

  it('offers each browser its own store', () => {
    expect(storeFor('chrome-web-store', all)).toEqual({ url: CHROME, label: 'Add to Chrome' });
    expect(storeFor('edge', all)).toEqual({ url: EDGE, label: 'Add to Edge' });
    expect(storeFor('firefox', all)).toEqual({ url: FIREFOX, label: 'Add to Firefox' });
  });

  it('sends Edge to the Chrome Web Store until its own listing exists', () => {
    expect(storeFor('edge', { ...all, edge: null })).toEqual({ url: CHROME, label: 'Add to Edge' });
  });

  it('never sends Firefox to a Chromium store', () => {
    expect(storeFor('firefox', { ...all, firefox: null })).toBeNull();
  });

  it('offers nothing where no listing fits', () => {
    expect(storeFor('safari', all)).toBeNull();
    expect(storeFor('mobile', all)).toBeNull();
    expect(storeFor('chrome-web-store', none)).toBeNull();
    expect(storeFor(null, all)).toBeNull();
    expect(storeFor('unknown', all)).toEqual({ url: CHROME, label: 'Add to Chrome' });
  });
});
