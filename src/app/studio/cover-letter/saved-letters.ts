/**
 * Cover letters the user already wrote for a job, read back from `documents`.
 *
 * Every generation has been saved there since the builder shipped, but
 * nothing ever loaded it: a refresh lost the letter, and getting it back cost
 * another Sonnet call. The page now opens on the latest one.
 *
 * Pure. The row content is stored JSON, so it is checked here rather than
 * trusted: a row that doesn't have the shape is skipped, not shown broken.
 */

import type { CoverLetterOutput, CoverLetterStyle, CoverLetterVariant } from '@/app/studio/resume/actions';

/** How many past generations the page offers. */
export const SAVED_LETTERS_SHOWN = 3;

export interface SavedLetter {
  id: string;
  /** ISO timestamp the letters were written. */
  createdAt: string;
  output: CoverLetterOutput;
}

const STYLES = new Set<CoverLetterStyle>(['concise', 'standard', 'assertive']);

const isString = (v: unknown): v is string => typeof v === 'string';
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter(isString) : []);

function variantFrom(v: unknown): CoverLetterVariant | null {
  if (!v || typeof v !== 'object') return null;
  const { style, styleLabel, body, wordCount } = v as Record<string, unknown>;
  if (!isString(style) || !STYLES.has(style as CoverLetterStyle) || !isString(body) || body.trim() === '') return null;
  return {
    style: style as CoverLetterStyle,
    styleLabel: isString(styleLabel) && styleLabel.trim() ? styleLabel : style,
    body,
    wordCount: typeof wordCount === 'number' && Number.isFinite(wordCount) ? wordCount : body.split(/\s+/).length,
  };
}

/** One stored generation, or null when its content isn't a set of letters. */
export function outputFrom(content: unknown): CoverLetterOutput | null {
  if (!content || typeof content !== 'object') return null;
  const c = content as Record<string, unknown>;
  const variants = Array.isArray(c.variants)
    ? c.variants.map(variantFrom).filter((v): v is CoverLetterVariant => v !== null)
    : [];
  if (variants.length === 0) return null;

  const h = c.header && typeof c.header === 'object' ? (c.header as Record<string, unknown>) : {};
  const optional = (k: string) => (isString(h[k]) && (h[k] as string).trim() ? { [k]: h[k] as string } : {});
  return {
    header: { name: isString(h.name) ? h.name : '', ...optional('email'), ...optional('phone'), ...optional('linkedin'), ...optional('location') },
    variants,
    keywords_matched: strings(c.keywords_matched),
    keywords_missing: strings(c.keywords_missing),
  };
}

/** Rows from `documents`, newest first in, to the letters the page shows. */
export function savedLettersFrom(
  rows: ReadonlyArray<{ id: string; created_at: string; content: unknown }> | null | undefined,
): SavedLetter[] {
  const out: SavedLetter[] = [];
  for (const row of rows ?? []) {
    const output = outputFrom(row.content);
    if (output) out.push({ id: row.id, createdAt: row.created_at, output });
    if (out.length === SAVED_LETTERS_SHOWN) break;
  }
  return out;
}
