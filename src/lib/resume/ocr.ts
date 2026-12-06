import 'server-only';

import { z } from 'zod';
import { HAIKU_MODEL, SONNET_MODEL, isLlmEnabled, structuredFromPdf } from '@/lib/llm';
import type { ResumeSignal } from '@/lib/types';
import { locationFromHeader } from './header-location';
import { normalizeSignal, resumeSignalSchema } from './parse';

/**
 * OCR fallback for resumes with no text layer.
 *
 * `extractText` reads a PDF's embedded text. A scanned or photographed resume
 * has none, so extraction returns an empty string and the whole flow lands on
 * the "we couldn't read that" edge state — for a file a human can read fine.
 * This reads it visually instead: Claude renders each page and extracts
 * straight into `ResumeSignal`, the same shape the text path produces.
 *
 * Straight to the structured shape rather than PDF -> raw text -> a second
 * parse call: the output is a handful of fields instead of the whole document,
 * which roughly halves the cost.
 *
 * Model ladder — Haiku first, Sonnet only if Haiku returns nothing usable.
 * Haiku handles a clean single-column scan; it degrades on skewed, photographed
 * or dense two-column layouts, which is exactly where escalation earns its
 * ~2x. Most resumes never reach Sonnet.
 *
 * DOCX never comes here: mammoth extracts its text reliably, so there is no
 * such thing as a "scanned" DOCX.
 */

const SYSTEM_PROMPT = `You read a resume that has been supplied as page images (a scan or photo, with no
selectable text) and extract structured career signal for a job-matching app.

Report only what you can actually read on the page. If a field has no support in the document, return
an empty array (or null for years_experience/seniority) — never guess, and never fill a field from
what a resume "usually" contains. Scans are imperfect: if a word is illegible, omit it rather than
inventing a plausible reading. "seniority" is your best single assessment of the candidate's current
level, chosen from the given enum.

Also return "header_text": the lines at the very top of the first page, transcribed verbatim — the
block carrying the candidate's name and contact details, before any section heading. Transcribe what
is printed, in order, and return an empty string if the page has no such block. It is checked against
the rest of your answer, so do not tidy, summarise or complete it.

"location" is where the CANDIDATE lives, and it comes only from that header block. Employer
addresses, office locations and the cities attached to past roles are NOT the candidate's location,
even when the resume lists only one city. Many resumes give no location at all; when the header does
not state one, return null. Returning null is always correct there — a guessed city silently filters
the user's job search to the wrong part of the country.`;

const PROMPT = `Extract this candidate's career signal: their skills, job titles, industries, total years of
experience, current seniority level, highest completed degree, and where they are based. Transcribe
the header block verbatim into "header_text".`;

/**
 * The OCR schema is the shared resume shape plus the transcribed header.
 *
 * The header is asked for so the location can be checked the same way the text
 * path checks it. `extractText` gives that path a document to compare against;
 * a scan has none — the pages go to the model as images and no text ever
 * exists in our code — so before this the prompt was the only thing standing
 * between a scanned resume and a city lifted from its work history, which is
 * exactly the bug the text path was fixed for.
 *
 * It is stripped before the signal is returned: nothing downstream stores or
 * reads it, and it is a verbatim slab of the user's contact details.
 */
const ocrSchema = resumeSignalSchema.extend({
  header_text: z.string().default(''),
});

export interface OcrResult {
  signal: ResumeSignal;
  /** Which model produced it — recorded so escalation rate is observable. */
  model: string;
}

/**
 * Reads a scanned resume PDF. Returns null when the LLM is disabled or both
 * models fail, so the caller can fall through to the parse-failure screen.
 * Never throws.
 *
 * The caller is responsible for claiming LLM budget before calling this: a
 * user could otherwise re-upload repeatedly to burn spend (see
 * docs/SECURITY.md).
 */
export async function parseResumeFromScan(bytes: ArrayBuffer): Promise<OcrResult | null> {
  if (!isLlmEnabled()) return null;

  const pdfBase64 = Buffer.from(bytes).toString('base64');

  for (const model of [HAIKU_MODEL, SONNET_MODEL]) {
    const parsed = await structuredFromPdf({
      schema: ocrSchema,
      system: SYSTEM_PROMPT,
      prompt: PROMPT,
      pdfBase64,
      model,
      label: `resume-ocr:${model}`,
    });

    if (!parsed) continue;

    const { header_text, ...rest } = parsed;
    const signal = normalizeSignal(rest);
    // Same guard as the text path, against the header the model transcribed.
    // A model that invents a city will not usually also invent it into the
    // header it was asked to copy, so the two disagreeing is the tell.
    signal.location = locationFromHeader(header_text, signal.location);
    // An all-empty signal means the model read the pages but found nothing —
    // for a resume that is a failed read, not a candidate with no history, so
    // it escalates rather than being accepted.
    if (isUsable(signal)) return { signal, model };

    console.warn(`[resume-ocr] ${model} returned an empty signal; escalating`);
  }

  return null;
}

/** A read is usable if it recovered any substantive field. */
function isUsable(signal: ResumeSignal): boolean {
  return (
    signal.titles.length > 0 ||
    signal.skills.length > 0 ||
    signal.industries.length > 0 ||
    signal.years_experience !== null ||
    signal.seniority !== null
  );
}

/**
 * Whether extracted text is too thin to be a real resume, i.e. the PDF is
 * almost certainly a scan.
 *
 * A scanned PDF usually extracts to "" but not always — some carry a handful
 * of characters from a header, a watermark, or a stray embedded font, so an
 * emptiness check alone would miss them and hand the parser a few words of
 * noise. 200 characters is well below any real resume and comfortably above
 * that incidental text.
 */
export const MIN_RESUME_TEXT_CHARS = 200;

export function looksLikeScan(text: string): boolean {
  return text.trim().length < MIN_RESUME_TEXT_CHARS;
}
