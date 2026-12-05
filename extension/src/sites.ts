/**
 * Where the extension may read pages without being asked each time.
 *
 * The side panel stays open while the user moves between tabs, so it reads the
 * page in front of them as it changes. It may do that on these job sites from
 * install (they are the manifest's host_permissions, so Chrome names them in
 * the install prompt), and on any other site only once the user grants it from
 * the panel (ANY_SITE, an optional host permission).
 *
 * Reading happens in the browser. Nothing leaves it until the user presses
 * Save, Tailor or Fill: see the privacy policy's extension section.
 *
 * Job sites only: no list here may name a domain that also hosts something
 * personal. Workday's career sites (myworkdayjobs.com, myworkdaysite.com) are
 * in; its employee app (myworkday.com), which holds payroll, is not. The same
 * goes for HR suites such as ADP and UltiPro: only their recruiting hosts.
 * Plain http is left out; every listed site serves https.
 */
export const JOB_SITES: readonly string[] = [
  // Applicant tracking systems: where most postings and applications live.
  'https://*.greenhouse.io/*',
  'https://*.lever.co/*',
  'https://*.ashbyhq.com/*',
  'https://*.myworkdayjobs.com/*',
  'https://*.myworkdaysite.com/*',
  'https://*.smartrecruiters.com/*',
  'https://*.icims.com/*',
  'https://*.jobvite.com/*',
  'https://*.bamboohr.com/*',
  'https://*.workable.com/*',
  'https://*.recruitee.com/*',
  'https://*.breezy.hr/*',
  'https://*.applytojob.com/*',
  'https://*.taleo.net/*',
  'https://ats.rippling.com/*',
  'https://recruiting.paylocity.com/*',
  'https://recruiting.ultipro.com/*',
  'https://recruiting2.ultipro.com/*',
  // Job boards.
  'https://www.linkedin.com/*',
  'https://*.indeed.com/*',
  'https://www.glassdoor.com/*',
  'https://www.ziprecruiter.com/*',
  'https://wellfound.com/*',
  'https://www.usajobs.gov/*',
];

/** Every https site: the optional permission the panel asks for. */
export const ANY_SITE: readonly string[] = ['https://*/*'];

/**
 * Whether a URL falls under one of these match patterns. Only the forms used
 * above: `https://host/*` and `https://*.domain/*`, where `*.domain` also
 * covers the bare domain, as Chrome's match patterns do.
 */
export function matchesSites(url: string, patterns: readonly string[]): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:') return false;
  const host = parsed.hostname.toLowerCase();
  return patterns.some((pattern) => {
    const m = /^https:\/\/([^/]+)\/\*$/.exec(pattern);
    if (!m) return false;
    const want = m[1].toLowerCase();
    if (want === '*') return true;
    if (want.startsWith('*.')) {
      const domain = want.slice(2);
      return host === domain || host.endsWith(`.${domain}`);
    }
    return host === want;
  });
}

/** Pages no extension may script: the browser's own pages and its web stores. */
export function isScriptable(url: string | undefined): boolean {
  if (!url) return false;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
  const host = parsed.hostname;
  return !(
    host === 'chromewebstore.google.com' ||
    (host === 'chrome.google.com' && parsed.pathname.startsWith('/webstore')) ||
    host === 'microsoftedge.microsoft.com'
  );
}
