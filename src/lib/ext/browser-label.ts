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
 * Where this browser gets the extension from: the Chrome Web Store for
 * Chrome and every browser that installs from it (Edge, Brave, Arc, Opera,
 * Vivaldi), or nowhere yet. Phones and tablets can't run desktop extensions.
 */
export type InstallTarget = 'chrome-web-store' | 'firefox' | 'safari' | 'mobile' | 'unknown';

export function installTarget(userAgent: string): InstallTarget {
  const ua = userAgent;
  if (/Android|iPhone|iPad|Mobile/.test(ua)) return 'mobile';
  if (/Firefox\//.test(ua)) return 'firefox';
  if (/Chrome\/|Chromium\/|Edg\//.test(ua)) return 'chrome-web-store';
  if (/Safari\//.test(ua)) return 'safari';
  return 'unknown';
}
