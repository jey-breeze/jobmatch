/**
 * Merging what the model read with what the user corrected. Pure.
 *
 * `resumes.parsed` is never mutated — it stays the machine's answer so the two
 * can be shown side by side and a correction can be undone. Overrides live on
 * the profile, so a re-upload replaces the parse and leaves corrections alone.
 */

import { EMPTY_RESUME_SIGNAL, SENIORITY_LEVELS, type ResumeSignal } from '@/lib/types';
import { EXPERIENCE_AREAS } from '@/lib/experience-areas';
import { EDUCATION_LEVELS } from '@/lib/education';

/** Fields a user may correct. Deliberately not all of them — see `validate`. */
export const EDITABLE_FIELDS = [
  'years_experience',
  'experience_areas',
  'education_level',
  'seniority',
  'titles',
  'industries',
  'skills',
  'location',
] as const;

export type EditableField = (typeof EDITABLE_FIELDS)[number];
export type ResumeOverrides = Partial<Pick<ResumeSignal, EditableField>>;

/** The signal the app should act on: the parse, with corrections on top. */
export function mergeSignal(
  parsed: Partial<ResumeSignal> | null,
  overrides: ResumeOverrides | null,
): ResumeSignal {
  return { ...EMPTY_RESUME_SIGNAL, ...(parsed ?? {}), ...(overrides ?? {}) };
}

/**
 * Reads the overrides column, which is `jsonb` and therefore `unknown`.
 *
 * Narrow rather than cast: the column is user-writable and outlives any given
 * shape of `ResumeSignal`, so a field we have since renamed or retyped must be
 * dropped here instead of flowing into the matcher as the wrong type.
 */
export function readOverrides(value: unknown): ResumeOverrides {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const raw = value as Record<string, unknown>;
  const out: ResumeOverrides = {};

  if ('years_experience' in raw) {
    const v = raw.years_experience;
    if (v === null || typeof v === 'number') out.years_experience = v;
  }
  if (Array.isArray(raw.experience_areas)) {
    out.experience_areas = raw.experience_areas.flatMap((entry) => {
      if (!entry || typeof entry !== 'object') return [];
      const { area, years } = entry as Record<string, unknown>;
      return typeof area === 'string' && typeof years === 'number' ? [{ area, years }] : [];
    });
  }
  if ('education_level' in raw) {
    const v = raw.education_level;
    if (v === null) out.education_level = null;
    else if (typeof v === 'string' && EDUCATION_LEVELS.includes(v as never)) {
      out.education_level = v as ResumeSignal['education_level'];
    }
  }
  if ('seniority' in raw) {
    const v = raw.seniority;
    if (v === null) out.seniority = null;
    else if (typeof v === 'string' && SENIORITY_LEVELS.includes(v as never)) {
      out.seniority = v as ResumeSignal['seniority'];
    }
  }
  if ('location' in raw) {
    const v = raw.location;
    if (v === null || typeof v === 'string') out.location = v;
  }
  for (const field of ['titles', 'industries', 'skills'] as const) {
    if (Array.isArray(raw[field])) {
      out[field] = (raw[field] as unknown[]).filter((v): v is string => typeof v === 'string');
    }
  }

  return out;
}

/** Which fields the user has changed, for the "you set this" markers. */
export function overriddenFields(overrides: ResumeOverrides | null): Set<EditableField> {
  return new Set(Object.keys(overrides ?? {}) as EditableField[]);
}

// ------------------------------------------------------------- provenance

/**
 * Why a field reads the way it does.
 *
 * An empty box invites someone to fill in something we deliberately declined
 * to guess — location is the clearest case, where a blank means "your header
 * does not state one", not "we failed". Saying so is the difference between a
 * gap and a mistake.
 */
export function provenanceFor(field: EditableField, value: unknown): string {
  const empty =
    value === null ||
    value === undefined ||
    (Array.isArray(value) && value.length === 0) ||
    value === '';

  switch (field) {
    case 'location':
      return empty
        ? 'Your résumé header states no location. We only read one from the contact block — never from your work history, which would be a past employer’s city.'
        : 'Read from the contact block at the top of your résumé.';
    case 'education_level':
      return empty
        ? 'No completed degree stated. An in-progress or expected degree does not count.'
        : 'The highest degree your résumé shows as completed.';
    case 'years_experience':
      return empty ? 'No dates we could total.' : 'Totalled from the dated roles on your résumé.';
    case 'experience_areas':
      return empty
        ? 'We could not attribute your years to kinds of work — usually means the roles carry no dates. Without this, a job asking for "5 years in finance" can only be answered "we cannot tell".'
        : 'Split from your dated roles. This is what answers a job asking for years in a specific field.';
    case 'seniority':
      return empty ? 'No level stated on your résumé.' : 'Our best single read of your current level.';
    case 'titles':
      return empty ? 'No job titles found.' : 'Your recent job titles, most recent first.';
    case 'industries':
      return empty ? 'No industries found.' : 'Inferred from your employers.';
    case 'skills':
      return empty
        ? 'No skills section found.'
        : 'The most significant skills, capped at 15 — the matcher reads no further.';
  }
}

// -------------------------------------------------------------- validation

export interface ValidationResult {
  ok: boolean;
  errors: Partial<Record<EditableField, string>>;
}

/**
 * Checks a correction before it is trusted.
 *
 * Matters more than validating the parse did: once someone types a number
 * themselves the app treats it as fact, so a bad edit corrupts matching more
 * thoroughly than a bad parse — there is no "the model got it wrong" to fall
 * back on.
 */
export function validateOverrides(
  o: ResumeOverrides,
  parsed?: Partial<ResumeSignal> | null,
): ValidationResult {
  const errors: ValidationResult['errors'] = {};

  const years = o.years_experience;
  if (years !== undefined && years !== null) {
    if (!Number.isFinite(years) || years < 0 || years > 60) {
      errors.years_experience = 'Enter a number between 0 and 60.';
    }
  }

  const areas = o.experience_areas;
  if (areas !== undefined) {
    if (areas.some((a) => !EXPERIENCE_AREAS.includes(a.area as never))) {
      errors.experience_areas = 'Pick each area from the list.';
    } else if (areas.some((a) => !Number.isFinite(a.years) || a.years < 0 || a.years > 60)) {
      errors.experience_areas = 'Each area needs a number between 0 and 60.';
    } else if (new Set(areas.map((a) => a.area)).size !== areas.length) {
      errors.experience_areas = 'Each area can only appear once.';
    } else {
      // The sum may not exceed the career total. A hand edit gets this wrong
      // easily, and it would quietly overstate every scoped requirement.
      // The effective total, not just an overridden one: editing areas alone
      // still has to stay under whatever total the profile actually carries.
      const total =
        o.years_experience !== undefined ? o.years_experience : (parsed?.years_experience ?? null);
      const sum = areas.reduce((n, a) => n + a.years, 0);
      if (total !== null && sum > total) {
        errors.experience_areas = `Your areas add up to ${sum} years, more than the ${total} total.`;
      }
    }
  }

  if (o.education_level !== undefined && o.education_level !== null) {
    if (!EDUCATION_LEVELS.includes(o.education_level)) {
      errors.education_level = 'Pick a level from the list.';
    }
  }

  if (o.skills !== undefined && o.skills.length > 15) {
    errors.skills = 'Fifteen skills maximum — the matcher reads no further.';
  }

  return { ok: Object.keys(errors).length === 0, errors };
}
