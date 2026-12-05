import { MAX_MAIN_TEXT_CHARS, type PageJob, type RawPage } from './page-job';
import type { CaptureEdits } from './protocol';

/**
 * A job's own fields as a person types them: correcting what the extension
 * read off a page, and adding a job by hand (in the extension's panel and in
 * Weavio's Add a job form, which build the same request). Pure, so both forms
 * stay thin and this stays tested. Weavio applies the fields on Save
 * (captureJob's edits).
 */

/** The fields the person can correct, as typed. */
export interface JobFields {
  title: string;
  company: string;
  location: string;
  /** Pay as typed: "$120k – $150k", "$40/hr". Weavio reads it on Save. */
  salary: string;
  description: string;
}

/** The form for a job added by hand, as typed. */
export interface ManualFields extends JobFields {
  url: string;
}

/**
 * The fields as the panel read them, ready to edit. The page reading has no
 * pay of its own (Weavio reads it from the description on Save), so salary
 * starts empty: typed, it replaces what the description says.
 */
export function fieldsOf(job: PageJob): JobFields {
  return {
    title: job.title ?? '',
    company: job.company ?? '',
    location: job.location ?? '',
    salary: '',
    description: job.description ?? '',
  };
}

/**
 * Only what the person changed, trimmed: null when nothing did. A cleared
 * title or employer keeps the reading (Weavio needs both); a cleared location
 * removes it.
 */
export function editsFrom(read: PageJob, fields: JobFields): CaptureEdits | null {
  const edits: CaptureEdits = {};
  const title = fields.title.trim();
  const company = fields.company.trim();
  const location = fields.location.trim();
  const salary = fields.salary.trim();
  const description = fields.description.trim();
  if (title && title !== (read.title ?? '')) edits.title = title;
  if (company && company !== (read.company ?? '')) edits.company = company;
  if (location !== (read.location ?? '')) edits.location = location || null;
  if (salary) edits.salary = salary;
  if (description && description !== (read.description ?? '').trim()) edits.description = description;
  return Object.keys(edits).length > 0 ? edits : null;
}

/** The reading with the person's corrections shown. Corrected means they've said it's a job. */
export function corrected(read: PageJob, edits: CaptureEdits | null): PageJob {
  if (!edits) return read;
  return {
    ...read,
    title: edits.title ?? read.title,
    company: edits.company ?? read.company,
    location: edits.location === undefined ? read.location : edits.location,
    description: edits.description ?? read.description,
    looksLikeJob: true,
  };
}

/** An empty form for a job added by hand, starting from the page's address when it's a web page. */
export function emptyManual(pageUrl: string | null): ManualFields {
  const url = pageUrl && /^https?:\/\//i.test(pageUrl) ? pageUrl : '';
  return { url, title: '', company: '', location: '', salary: '', description: '' };
}

export type ManualCheck =
  | { ok: true; raw: RawPage; edits: CaptureEdits; job: PageJob }
  | { ok: false; message: string };

/**
 * A job added by hand, as what Save sends: a page built from the form (its
 * address, and the description as its text) plus every field as an edit, so
 * Weavio takes the person's title, employer and location as given.
 */
export function manualJob(fields: ManualFields): ManualCheck {
  const title = fields.title.trim();
  const company = fields.company.trim();
  const location = fields.location.trim();
  const salary = fields.salary.trim();
  const description = fields.description.trim();
  if (!title || !company) return { ok: false, message: 'Add the job title and the company.' };

  let url: URL;
  try {
    url = new URL(fields.url.trim());
  } catch {
    return { ok: false, message: 'Add the link to the job posting, starting with https://.' };
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    return { ok: false, message: 'Add the link to the job posting, starting with https://.' };
  }

  const address = url.toString();
  return {
    ok: true,
    raw: {
      url: address,
      docTitle: title,
      ogTitle: null,
      ogSiteName: null,
      h1: title,
      jsonLd: [],
      mainText: description.slice(0, MAX_MAIN_TEXT_CHARS),
      frames: [],
    },
    edits: { title, company, location: location || null, ...(salary ? { salary } : {}) },
    job: {
      url: address,
      title,
      company,
      location: location || null,
      description,
      datePosted: null,
      employmentType: null,
      source: 'page',
      looksLikeJob: true,
    },
  };
}
