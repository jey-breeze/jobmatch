import { describe, expect, it } from 'vitest';
import { browserLabel } from '../browser-label';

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
