import type { RawPage } from '../../src/lib/ext/page-job';

/**
 * Runs inside the job page, via chrome.scripting.executeScript. Chrome sends
 * this function's source into the tab, so it must be self-contained: no
 * imports at runtime, no references to anything outside its own body (the
 * RawPage import above is a type and disappears at build).
 *
 * It only gathers raw material; src/lib/ext/page-job.ts interprets it. Caps
 * mirror MAX_* there, repeated because this body can't reference them.
 */
export function collectPage(): RawPage {
  const MAIN_TEXT_CAP = 50_000;
  const JSON_LD_BLOCKS = 20;
  const JSON_LD_CHARS = 100_000;
  // A "main" region shorter than this is usually a wrapper, not the content.
  const MIN_MAIN_TEXT = 200;

  const meta = (selector: string): string | null => {
    const value = document.querySelector(selector)?.getAttribute('content')?.trim();
    return value ? value : null;
  };

  const jsonLd = Array.from(document.querySelectorAll('script[type="application/ld+json"]'))
    .map((el) => el.textContent ?? '')
    .filter((text) => text.trim().length > 0 && text.length <= JSON_LD_CHARS)
    .slice(0, JSON_LD_BLOCKS);

  const main = document.querySelector<HTMLElement>('main, [role="main"], article');
  const mainText = main?.innerText && main.innerText.trim().length >= MIN_MAIN_TEXT ? main.innerText : document.body?.innerText ?? '';

  return {
    url: location.href,
    docTitle: document.title,
    ogTitle: meta('meta[property="og:title"]'),
    ogSiteName: meta('meta[property="og:site_name"]'),
    h1: document.querySelector('h1')?.textContent?.trim() || null,
    jsonLd,
    mainText: mainText.slice(0, MAIN_TEXT_CAP),
  };
}
