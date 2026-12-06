import { z } from 'zod';
import type { ApplicationProfileData } from '@/lib/ext/protocol';

/**
 * The application profile: validation for the Settings form, and a first draft
 * built from what Weavio already knows (the account's name and email, and the
 * name and contact lines at the top of the resume), so most users only check
 * it rather than type it. Pure; the page and the action do the I/O.
 */

export type ApplicationProfile = ApplicationProfileData;

export const EMPTY_APPLICATION_PROFILE: ApplicationProfile = {
  first_name: null,
  last_name: null,
  preferred_name: null,
  pronouns: null,
  email: null,
  phone: null,
  city: null,
  region: null,
  country: null,
  postal_code: null,
  linkedin_url: null,
  github_url: null,
  portfolio_url: null,
  website_url: null,
  work_authorized: null,
  needs_sponsorship: null,
  willing_to_relocate: null,
  eeo_decline: false,
};

const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .transform((v) => (v ? v : null));

/** "linkedin.com/in/jane" to "https://linkedin.com/in/jane"; anything unparseable fails. */
function url(max: number) {
  return text(max).superRefine((v, ctx) => {
    if (v === null) return;
    try {
      const parsed = new URL(/^https?:\/\//i.test(v) ? v : `https://${v}`);
      if (!parsed.hostname.includes('.')) throw new Error('no host');
    } catch {
      ctx.addIssue({ code: 'custom', message: `“${v}” isn't a web address.` });
    }
  }).transform((v) => (v === null || /^https?:\/\//i.test(v) ? v : `https://${v}`));
}

export const applicationProfileSchema = z.object({
  first_name: text(100),
  last_name: text(100),
  preferred_name: text(100),
  pronouns: text(40),
  email: text(254).refine((v) => v === null || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), {
    message: 'Enter an email address like name@example.com.',
  }),
  phone: text(40).refine((v) => v === null || (v.replace(/\D/g, '').length >= 7 && /^[+\d\s().\-x]+$/i.test(v)), {
    message: 'Enter a phone number with at least 7 digits.',
  }),
  city: text(100),
  region: text(100),
  country: text(100),
  postal_code: text(20),
  linkedin_url: url(300),
  github_url: url(300),
  portfolio_url: url(300),
  website_url: url(300),
  work_authorized: z.boolean().nullable(),
  needs_sponsorship: z.boolean().nullable(),
  willing_to_relocate: z.boolean().nullable(),
  eeo_decline: z.boolean(),
}) satisfies z.ZodType<ApplicationProfile, unknown>;

/** "Jesse Briggs" to first "Jesse", last "Briggs"; a lone name is a first name. */
export function splitName(full: string | null | undefined): { first: string | null; last: string | null } {
  const parts = (full ?? '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { first: null, last: null };
  return { first: parts[0], last: parts.length > 1 ? parts.slice(1).join(' ') : null };
}

/**
 * Phone, LinkedIn and GitHub from a resume's text. Only the first 1,500
 * characters, where the contact lines are, so a reference's number or a
 * project link further down isn't taken for the candidate's.
 */
export function contactsFromResume(rawText: string | null | undefined): Pick<ApplicationProfile, 'phone' | 'linkedin_url' | 'github_url'> {
  const head = (rawText ?? '').slice(0, 1500);
  const phone = /(?:\+\d{1,3}[\s.-]?)?(?:\(\d{3}\)|\d{3})[\s.-]?\d{3}[\s.-]?\d{4}\b/.exec(head)?.[0] ?? null;
  const linkedin = /(?:https?:\/\/)?(?:[a-z]{2,3}\.)?linkedin\.com\/in\/[A-Za-z0-9_%-]+\/?/i.exec(head)?.[0] ?? null;
  const github = /(?:https?:\/\/)?(?:www\.)?github\.com\/[A-Za-z0-9-]+\/?(?![A-Za-z0-9-])/i.exec(head)?.[0] ?? null;
  const withScheme = (v: string | null) => (v === null || /^https?:\/\//i.test(v) ? v : `https://${v}`);
  return { phone, linkedin_url: withScheme(linkedin), github_url: withScheme(github) };
}

/** Lines at the top of a resume that name a section rather than the person. */
const NOT_A_NAME = /^(r[eé]sum[eé]|curriculum vitae|cv|profile|summary|contact)$/i;

/**
 * The candidate's name from a resume: the first line, when it reads like a
 * name (two to four words, letters only). ALL CAPS headers are title-cased.
 */
export function nameFromResume(rawText: string | null | undefined): string | null {
  const first = (rawText ?? '')
    .split('\n')
    .map((l) => l.trim())
    .find(Boolean);
  if (!first || NOT_A_NAME.test(first)) return null;
  if (!/^[\p{L}'’.-]+(?:\s+[\p{L}'’.-]+){1,3}$/u.test(first)) return null;
  return first === first.toUpperCase()
    ? first.toLowerCase().replace(/(^|[\s'’-])(\p{L})/gu, (_, sep: string, ch: string) => sep + ch.toUpperCase())
    : first;
}

/**
 * Where the candidate lives, from the resume's contact lines ("Portland, OR"
 * among the email and phone). Not the job preferences: those say where someone
 * would work, and forms ask where they live.
 */
export function locationFromResume(rawText: string | null | undefined): Pick<ApplicationProfile, 'city' | 'region' | 'country'> {
  const head = (rawText ?? '').split('\n').slice(0, 6).join(' | ');
  for (const piece of head.split(/\s*[|·•]\s*|\s{2,}/)) {
    const m = /^([\p{Lu}][\p{L}.' -]*?),\s*([\p{Lu}]{2}|[\p{Lu}][\p{L} ]+?)(?:,\s*([\p{L} ]+))?$/u.exec(piece.trim());
    if (m && !/@|\d/.test(piece)) return { city: m[1].trim(), region: m[2].trim(), country: m[3]?.trim() ?? null };
  }
  return { city: null, region: null, country: null };
}

/** A first draft of the profile for a user who hasn't saved one. */
export function draftApplicationProfile(known: {
  fullName: string | null;
  email: string | null;
  resumeText: string | null;
}): ApplicationProfile {
  const { first, last } = splitName(known.fullName || nameFromResume(known.resumeText));
  return {
    ...EMPTY_APPLICATION_PROFILE,
    first_name: first,
    last_name: last,
    email: known.email,
    ...locationFromResume(known.resumeText),
    ...contactsFromResume(known.resumeText),
  };
}

/** The profile's own fields from a stored row, leaving out user_id and updated_at. */
export function profileFromRow(row: ApplicationProfile & Record<string, unknown>): ApplicationProfile {
  const out = { ...EMPTY_APPLICATION_PROFILE };
  for (const key of Object.keys(EMPTY_APPLICATION_PROFILE) as (keyof ApplicationProfile)[]) {
    (out as Record<string, unknown>)[key] = row[key];
  }
  return out;
}
