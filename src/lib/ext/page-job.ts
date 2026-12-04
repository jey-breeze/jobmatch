/**
 * Turn what the browser extension read off a page into a job.
 *
 * The extension injects a tiny collector into the tab (extension/src/collect.ts)
 * that gathers raw material only; this module interprets it. It is pure — no
 * DOM, no Node APIs — so it is unit-tested, and it lives in src/lib so the
 * server can run the same code on the raw payload. That keeps the extension
 * thin: extraction improves by deploying Weavio, not by shipping an extension
 * update through store review.
 *
 * Preference order:
 *   1. schema.org JobPosting JSON-LD, which most job boards and ATSes embed for
 *      Google Jobs (Greenhouse, Lever, Workday, LinkedIn, Indeed, many career
 *      sites). Clean title, employer, location, and description.
 *   2. The page itself: og:title / first <h1> / document title, og:site_name,
 *      and the main text. Less precise; the capture step can refine it.
 *
 * Structured data is only trusted while it describes the page on screen. A
 * board that changes page without reloading (Ashby's) keeps the first
 * posting's JSON-LD and og:title in the head while showing another posting:
 * moving from Customer Success Manager to Solutions Architect read as Customer
 * Success Manager. A posting whose title appears nowhere in the visible page
 * is taken as left over, and the page is read instead.
 */

/** What the injected collector returns. Everything a string; no parsing. */
export interface RawPage {
  url: string;
  docTitle: string;
  ogTitle: string | null;
  ogSiteName: string | null;
  h1: string | null;
  /** Raw contents of each <script type="application/ld+json">. */
  jsonLd: string[];
  /** innerText of the page's main region (or body), already capped. */
  mainText: string;
  /**
   * Addresses of job-system frames embedded in the page, such as a Greenhouse
   * board on an employer's own careers site, where the posting lives in the
   * frame and the page around it says nothing about it. The panel keeps only a
   * frame a capture resolver claims (capture-resolvers/index.ts), so nothing
   * else on the page travels with a Save. Absent from older extension builds.
   */
  frames?: string[];
}

export interface PageJob {
  url: string;
  title: string | null;
  company: string | null;
  location: string | null;
  /** Plain text. */
  description: string;
  datePosted: string | null;
  employmentType: string | null;
  /** Where the fields came from: structured data, or the page text. */
  source: 'structured' | 'page';
  /** Structured data says so, or the text reads like a posting. */
  looksLikeJob: boolean;
}

/** Upper bounds, so a huge page can't produce an unbounded payload. */
export const MAX_DESCRIPTION_CHARS = 20_000;
export const MAX_MAIN_TEXT_CHARS = 50_000;
export const MAX_JSON_LD_BLOCKS = 20;
export const MAX_JSON_LD_CHARS = 100_000;
/** Embedded frames the page reader looks at, and the longest address it keeps. */
export const MAX_FRAMES = 10;
export const MAX_FRAME_URL_CHARS = 2048;

const clean = (s: string) => s.replace(/\s+/g, ' ').trim();

function str(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const s = clean(value);
  return s ? s : null;
}

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ndash: '–',
  mdash: '—',
  rsquo: '’',
  lsquo: '‘',
  rdquo: '”',
  ldquo: '“',
  hellip: '…',
  bull: '•',
};

function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, code: string) => {
    if (code[0] === '#') {
      const n = code[1] === 'x' || code[1] === 'X' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : match;
    }
    return ENTITIES[code.toLowerCase()] ?? match;
  });
}

/** HTML (as found in JSON-LD descriptions) to readable plain text. */
export function htmlToText(html: string): string {
  // Some sites double-encode: the description is escaped HTML ("&lt;p&gt;").
  let s = /&lt;\/?[a-z]/i.test(html) ? decodeEntities(html) : html;
  s = s
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    // Each item starts its own line; closing </li> adds nothing, so a list
    // stays tight instead of gaining a blank line per item.
    .replace(/<li[^>]*>/gi, '\n• ')
    .replace(/<\/(p|div|ul|ol|h[1-6]|section|tr)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');
  s = decodeEntities(s);
  return s
    .split('\n')
    .map((line) => line.replace(/[ \t\u00a0]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

type Node = Record<string, unknown>;

function isJobPosting(node: Node): boolean {
  const type = node['@type'];
  return type === 'JobPosting' || (Array.isArray(type) && type.includes('JobPosting'));
}

/** Depth-first search for a JobPosting node, through arrays and @graph. */
function findJobPosting(value: unknown, depth = 0): Node | null {
  if (depth > 6 || value === null || typeof value !== 'object') return null;
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = findJobPosting(item, depth + 1);
      if (found) return found;
    }
    return null;
  }
  const node = value as Node;
  if (isJobPosting(node)) return node;
  if (node['@graph']) return findJobPosting(node['@graph'], depth + 1);
  return null;
}

function orgName(value: unknown): string | null {
  if (typeof value === 'string') return str(value);
  if (Array.isArray(value)) return orgName(value[0]);
  if (value && typeof value === 'object') return str((value as Node).name);
  return null;
}

function placeName(value: unknown): string | null {
  if (!value || typeof value !== 'object') return str(value);
  const place = value as Node;
  const address = place.address;
  if (typeof address === 'string') return str(address);
  if (address && typeof address === 'object') {
    const a = address as Node;
    const country = typeof a.addressCountry === 'object' ? orgName(a.addressCountry) : str(a.addressCountry);
    const parts = [str(a.addressLocality), str(a.addressRegion), country].filter((p): p is string => Boolean(p));
    // Drop a trailing "US"/"USA" when a city or region is already named.
    if (parts.length > 1 && /^(US|USA|United States( of America)?)$/i.test(parts[parts.length - 1])) parts.pop();
    if (parts.length) return parts.join(', ');
  }
  return str(place.name);
}

function locationOf(posting: Node): string | null {
  const locations = (Array.isArray(posting.jobLocation) ? posting.jobLocation : [posting.jobLocation])
    .map(placeName)
    .filter((p): p is string => Boolean(p));
  const unique = [...new Set(locations)];
  const type = posting.jobLocationType;
  const remote = type === 'TELECOMMUTE' || (Array.isArray(type) && type.includes('TELECOMMUTE'));
  if (remote) return unique.length ? `Remote · ${unique[0]}` : 'Remote';
  if (unique.length > 2) return `${unique[0]} + ${unique.length - 1} more`;
  return unique.length ? unique.join(' · ') : null;
}

function employmentTypeOf(value: unknown): string | null {
  const types = (Array.isArray(value) ? value : [value]).map(str).filter((t): t is string => Boolean(t));
  if (!types.length) return null;
  return types.map((t) => t.replace(/_/g, ' ').toLowerCase()).join(', ');
}

/** Words that show up together on real postings. Three or more reads as a job. */
const JOB_SIGNALS = [
  /responsibilit/i,
  /qualification/i,
  /requirements?\b/i,
  /\bapply\b/i,
  /years? of experience/i,
  /salary|compensation|pay range/i,
  /benefits/i,
  /about the (role|job|position|team)/i,
  /what you('ll| will) do/i,
  /full[- ]time|part[- ]time|contract/i,
];

function readsLikeJob(text: string): boolean {
  return JOB_SIGNALS.filter((re) => re.test(text)).length >= 3;
}

function cap(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max).trimEnd()}…` : text;
}

/**
 * The employer, from how job pages title themselves, when nothing better is
 * available: "Job Application for PM at Acme", "PM @ Acme", "Acme - PM",
 * "PM | Acme". The known title anchors the split so a hyphen inside the job
 * title isn't mistaken for the separator.
 */
export function companyFromTitle(docTitle: string, title: string | null): string | null {
  const doc = clean(docTitle);
  if (!doc) return null;
  const known = title ? clean(title).toLowerCase() : null;

  // Greedy prefix: split on the last " at " / " @ ", after any in the title.
  const at = /^.*\s(?:at|@)\s+(.+)$/i.exec(doc);
  if (at) return str(at[1].split(/\s[|–—-]\s/)[0]);

  const parts = doc.split(/\s[|–—-]\s/).map(clean).filter(Boolean);
  if (parts.length === 2 && known) {
    if (parts[0].toLowerCase() === known) return str(parts[1]);
    if (parts[1].toLowerCase() === known) return str(parts[0]);
  }
  return null;
}

/** Where job-board pages turn from the posting into chrome and apply forms. */
const END_OF_POSTING =
  /\n(?:Create a Job Alert|Apply for this job|Submit (?:your )?application|Autofill (?:my|your) application|Similar jobs|Share this job)\b/i;

/**
 * Page text minus the obvious surroundings: skip ahead past the title when it
 * appears near the top (dropping "Back to jobs"-style navigation), and stop
 * where the apply form or related-jobs list starts.
 */
export function trimPageText(text: string, title: string | null): string {
  let s = text.trim();
  if (title) {
    const at = s.toLowerCase().indexOf(clean(title).toLowerCase());
    if (at >= 0 && at < 600) {
      const lineEnd = s.indexOf('\n', at);
      s = lineEnd >= 0 ? s.slice(lineEnd + 1).trim() : s;
    }
  }
  const end = END_OF_POSTING.exec(s);
  if (end && end.index >= 200) s = s.slice(0, end.index).trim();
  return s;
}

/** A structured description this short is usually a summary, not the posting. */
const THIN_DESCRIPTION_CHARS = 1_000;

/** Visible text shorter than this says too little to judge structured data by. */
const MIN_EVIDENCE_CHARS = 200;

/** Lowercase words only, so "Sr. Engineer (Remote)" and "sr engineer remote" compare equal. */
const words = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/**
 * Whether a structured title describes the page as it is now: it appears in
 * the visible text, the first heading or the tab title, or the heading is a
 * shorter form of it ("Software Engineer II" for "Software Engineer II,
 * Payments (Remote)"). Every genuine posting shows its own title somewhere; a
 * leftover from the previous page usually doesn't.
 */
export function onPage(title: string, raw: RawPage): boolean {
  const wanted = words(title);
  if (!wanted) return true;
  // Only a page that shows something can contradict its structured data. With
  // no heading and next to no text (the collector couldn't read it, or it
  // renders elsewhere), there's no evidence, so the structured data stands.
  const heading = raw.h1 ? words(raw.h1) : '';
  if (!heading && raw.mainText.trim().length < MIN_EVIDENCE_CHARS) return true;
  if ([raw.h1, raw.docTitle, raw.mainText].some((text) => text !== null && words(text).includes(wanted))) return true;
  // One word ("Careers", the company's name) is too little to vouch for it.
  return heading.split(' ').length >= 2 && wanted.includes(heading);
}

// ---------------------------------------------------------------- LinkedIn

/**
 * LinkedIn, signed in, embeds no JobPosting data, and its search and
 * recommendation pages show the posting in a side pane beside the results
 * list. Read as a plain page, the list came first: the description started
 * "Jobs based on your preferences… 99+ results" and the title was the whole
 * tab name, "Client Success Manager- Mid Market | Hinge Health | LinkedIn".
 *
 * So on LinkedIn the posting is found by the words the pane shows, which hold
 * steadier than LinkedIn's generated class names: the tab title is "Title |
 * Company | LinkedIn", the description sits between "About the job" and the
 * first of the blocks LinkedIn puts after it, and the line under the title
 * starts with the location. Signed out, LinkedIn does embed JobPosting data,
 * which the structured path reads first.
 */
const LINKEDIN_HOST = /(^|\.)linkedin\.com$/i;

const LINKEDIN_POSTING_START = /(?:^|\n)About the job[ \t]*\n/;

/** The blocks LinkedIn shows after a posting's own text. */
const LINKEDIN_POSTING_END =
  /\n(?:Benefits found in job post|Job search faster with Premium|About the company|Set alert for similar jobs|People also viewed|Similar jobs|More jobs for you|Looking for talent\?)/;

function hostname(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
}

/**
 * Title and employer from a LinkedIn tab title: "(3) Client Success Manager |
 * Hinge Health | LinkedIn". The "(3)" is LinkedIn's unread count. A title with
 * a bar of its own keeps it; the employer is the last part before "LinkedIn".
 * Null for tabs that name no job ("Jobs | LinkedIn").
 */
export function linkedInTitle(docTitle: string): { title: string; company: string } | null {
  const parts = clean(docTitle)
    .replace(/^\(\d+\+?\)\s*/, '')
    .split(/\s\|\s/)
    .map(clean)
    .filter(Boolean);
  if (parts.length && /^linkedin$/i.test(parts[parts.length - 1])) parts.pop();
  if (parts.length < 2) return null;
  return { title: parts.slice(0, -1).join(' | '), company: parts[parts.length - 1] };
}

/** The posting's own text: after "About the job", before LinkedIn's own blocks. */
export function linkedInDescription(text: string): string | null {
  const start = LINKEDIN_POSTING_START.exec(text);
  if (!start) return null;
  let s = text.slice(start.index + start[0].length);
  const end = LINKEDIN_POSTING_END.exec(s);
  if (end) s = s.slice(0, end.index);
  // A collapsed description ends in LinkedIn's "… more" toggle.
  s = s.replace(/\s*…\s*(?:see )?more\s*$/i, '').trim();
  return s || null;
}

/**
 * The line under the title reads "United States · Reposted 4 days ago · Over
 * 100 people clicked apply"; its first part is the location. A "Remote" or
 * "Hybrid" chip in the header is added in front, as the structured path does.
 */
export function linkedInLocation(text: string, title: string): string | null {
  const start = LINKEDIN_POSTING_START.exec(text);
  const head = start ? text.slice(0, start.index) : text;
  const at = head.lastIndexOf(title);
  if (at < 0) return null;
  const lines = head
    .slice(at + title.length)
    .split('\n')
    .map(clean)
    .filter(Boolean);
  const first = lines[0]?.split(' · ')[0];
  const place = first && !/\b(ago|applicants?|clicked|people|promoted)\b/i.test(first) && first.length <= 80 ? first : null;
  const workplace = lines.find((line) => /^(Remote|Hybrid|On-site)$/i.test(line)) ?? null;
  if (workplace && place) return `${workplace} · ${place}`;
  return place ?? workplace;
}

function readLinkedIn(raw: RawPage): PageJob | null {
  const named = linkedInTitle(raw.docTitle);
  const description = linkedInDescription(raw.mainText);
  if (!named || !description) return null;
  return {
    url: raw.url,
    title: named.title,
    company: named.company,
    location: linkedInLocation(raw.mainText, named.title),
    description: cap(description, MAX_DESCRIPTION_CHARS),
    datePosted: null,
    employmentType: null,
    source: 'page',
    looksLikeJob: true,
  };
}

// ---------------------------------------------------------------- interpret

export function interpretPage(raw: RawPage): PageJob {
  // A structured title the page doesn't show: the head is left over from the
  // posting before this one, and its og:title with it.
  let stale: string | null = null;
  for (const block of raw.jsonLd.slice(0, MAX_JSON_LD_BLOCKS)) {
    if (block.length > MAX_JSON_LD_CHARS) continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(block);
    } catch {
      continue;
    }
    const posting = findJobPosting(parsed);
    if (!posting) continue;

    const postingTitle = str(posting.title);
    if (postingTitle && !onPage(postingTitle, raw)) {
      stale = postingTitle;
      continue;
    }

    const title = postingTitle ?? str(raw.ogTitle) ?? str(raw.h1);
    const structured =
      typeof posting.description === 'string' && posting.description.trim() ? htmlToText(posting.description) : '';
    const pageText = trimPageText(raw.mainText, title);
    // Some boards (USAJOBS) put only a summary in the structured data; the
    // full duties and qualifications are on the page. Prefer the fuller text.
    const description =
      structured && !(structured.length < THIN_DESCRIPTION_CHARS && pageText.length >= structured.length * 3)
        ? structured
        : pageText || structured;

    return {
      url: raw.url,
      title,
      company:
        orgName(posting.hiringOrganization) ?? str(raw.ogSiteName) ?? companyFromTitle(raw.docTitle, title),
      location: locationOf(posting),
      description: cap(description, MAX_DESCRIPTION_CHARS),
      datePosted: str(posting.datePosted),
      employmentType: employmentTypeOf(posting.employmentType),
      source: 'structured',
      looksLikeJob: true,
    };
  }

  if (LINKEDIN_HOST.test(hostname(raw.url))) {
    const linkedIn = readLinkedIn(raw);
    if (linkedIn) return linkedIn;
  }

  const text = raw.mainText.trim();
  const ogTitle = str(raw.ogTitle);
  const liveOgTitle = ogTitle && stale && words(ogTitle) === words(stale) ? null : ogTitle;
  const title = liveOgTitle ?? str(raw.h1) ?? str(raw.docTitle);
  return {
    url: raw.url,
    title,
    company: str(raw.ogSiteName) ?? companyFromTitle(raw.docTitle, title),
    location: null,
    description: cap(trimPageText(text, title), MAX_DESCRIPTION_CHARS),
    datePosted: null,
    employmentType: null,
    source: 'page',
    looksLikeJob: readsLikeJob(text),
  };
}
