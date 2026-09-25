/**
 * A default name for a connected browser, like "Chrome on macOS", so the
 * Settings list can tell browsers apart without asking the user to type one.
 * Pure: the caller passes the user agent (and Brave's marker, which Brave
 * hides from the UA string).
 */
export function browserLabel(userAgent: string, isBrave = false): string {
  const ua = userAgent;
  const browser = isBrave
    ? 'Brave'
    : /Edg\//.test(ua)
      ? 'Edge'
      : /OPR\//.test(ua)
        ? 'Opera'
        : /Firefox\//.test(ua)
          ? 'Firefox'
          : /Chrome\//.test(ua)
            ? 'Chrome'
            : /Safari\//.test(ua)
              ? 'Safari'
              : 'Browser';
  const os = /CrOS/.test(ua)
    ? 'ChromeOS'
    : /Android/.test(ua)
      ? 'Android'
      : /iPhone|iPad/.test(ua)
        ? 'iOS'
        : /Mac OS X|Macintosh/.test(ua)
          ? 'macOS'
          : /Windows/.test(ua)
            ? 'Windows'
            : /Linux/.test(ua)
              ? 'Linux'
              : null;
  return os ? `${browser} on ${os}` : browser;
}

/**
 * Where this browser gets the extension from: Edge Add-ons for Edge, Firefox
 * Add-ons for Firefox, the Chrome Web Store for Chrome and the other browsers
 * that install from it (Brave, Arc, Opera, Vivaldi), or nowhere yet (Safari).
 * Phones and tablets can't run desktop extensions.
 */
export type InstallTarget = 'chrome-web-store' | 'edge' | 'firefox' | 'safari' | 'mobile' | 'unknown';

export function installTarget(userAgent: string): InstallTarget {
  const ua = userAgent;
  if (/Android|iPhone|iPad|Mobile/.test(ua)) return 'mobile';
  if (/Firefox\//.test(ua)) return 'firefox';
  if (/Edg\//.test(ua)) return 'edge';
  if (/Chrome\/|Chromium\//.test(ua)) return 'chrome-web-store';
  if (/Safari\//.test(ua)) return 'safari';
  return 'unknown';
}

/** The store listings that exist, from the environment (src/lib/legal.ts). */
export interface StoreUrls {
  chrome: string | null;
  edge: string | null;
  firefox: string | null;
}

/**
 * The button to offer this browser: its own store when that listing exists.
 * Edge falls back to the Chrome Web Store, which it installs from too; an
 * unknown desktop browser gets the Chrome Web Store, the widest reach.
 */
export function storeFor(target: InstallTarget | null, stores: StoreUrls): { url: string; label: string } | null {
  switch (target) {
    case 'firefox':
      return stores.firefox ? { url: stores.firefox, label: 'Add to Firefox' } : null;
    case 'edge':
      if (stores.edge) return { url: stores.edge, label: 'Add to Edge' };
      return stores.chrome ? { url: stores.chrome, label: 'Add to Edge' } : null;
    case 'chrome-web-store':
    case 'unknown':
      return stores.chrome ? { url: stores.chrome, label: 'Add to Chrome' } : null;
    default:
      return null;
  }
}
