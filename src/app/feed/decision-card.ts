/**
 * Pure logic behind the job decision card. No I/O, no JSX.
 *
 * The card is a decision surface, not a job posting: the user chooses apply /
 * save / deny in about thirty seconds and never reads the description here.
 * That makes every value on it load-bearing, so the rules for deriving them
 * live in one tested place rather than inside the markup.
 */

import type { FeatureName, FeatureVector, SeniorityLevel } from '@/lib/types';
import { DEFAULT_WEIGHTS } from '@/lib/matching/heuristic';
import { AREA_LABELS, areasRelated } from '@/lib/experience-areas';
import type { PostingRequirement } from '@/lib/jobs/read-posting';
import { formatAge } from './format';
import type { StatedFacts } from './actions';

/** Hours per year the annualization assumes: 40/week, 52 weeks. */
const HOURS_PER_YEAR = 2080;

/** Widest precise pay string kept before decimals are dropped. */
const PRECISE_MAX_CHARS = 14;
/** From this width the value needs the tighter type size to stay on one line. */
const LONG_MIN_CHARS = 14;

export interface FactTile {
  label: string;
  value: string;
  /** Renders the dashed "absent" treatment rather than the neutral tile. */
  missing?: boolean;
  /** Value is long enough to need the tighter type size; it must never wrap. */
  long?: boolean;
}

/**
 * Pay, compacted so it never wraps.
 *
 * The handoff is explicit that the pay value is the first thing read and must
 * stay on one line, which rules out the feed's "$126,500 – $203,500" shape at
 * the tile's width. Repeated currency symbols and the spaces around the dash
 * go, and thousands become `k`: `$126.5k–203.5k`. Past 16 characters even that
 * is too wide, so the halves round to whole thousands.
 *
 * Hourly pay is shown hourly. `min`/`max` are stored annualized so everything
 * compares on one scale, but a job advertised at $18/hr never said $37,440 —
 * see `formatSalary`, which this deliberately mirrors rather than replaces.
 */
export function payTile(
  min: number | null,
  max: number | null,
  currency: string | null,
  period: string | null,
): FactTile {
  if (min == null && max == null) {
    return { label: 'Pay', value: 'Not posted', missing: true };
  }

  const symbol = currency === null || currency === 'USD' ? '$' : `${currency} `;

  if (period === 'hour') {
    const rate = (n: number) => `${symbol}${(n / HOURS_PER_YEAR).toFixed(2)}`;
    const value =
      min != null && max != null && min !== max
        ? `${rate(min)}–${(max / HOURS_PER_YEAR).toFixed(2)}/hr`
        : `${rate(min ?? max ?? 0)}/hr`;
    return { label: 'Pay', value, long: value.length >= LONG_MIN_CHARS };
  }

  const k = (n: number, precise: boolean) => {
    const thousands = n / 1000;
    if (!precise) return `${Math.round(thousands)}k`;
    // Trailing ".0" reads as noise on a round number.
    const fixed = thousands.toFixed(1);
    return `${fixed.endsWith('.0') ? Math.round(thousands) : fixed}k`;
  };

  const build = (precise: boolean) =>
    min != null && max != null && min !== max
      ? `${symbol}${k(min, precise)}–${k(max, precise)}`
      : `${symbol}${k((min ?? max) as number, precise)}`;

  // Thresholds anchored to the handoff's own worked example: "$126.5k–203.5k"
  // is 14 characters and is the widest form it shows at the tighter size, so
  // anything wider drops the decimals; 14 itself already needs that size.
  let value = build(true);
  if (value.length > PRECISE_MAX_CHARS) value = build(false);
  return { label: 'Pay', value, long: value.length >= LONG_MIN_CHARS };
}

const REMOTE_LABEL: Record<string, string> = {
  remote: 'Remote',
  hybrid: 'Hybrid',
  onsite: 'Onsite',
};

/** Work mode and place, in that order — the mode decides whether place matters. */
export function whereTile(location: string | null, remoteMode: string | null): FactTile {
  const mode = remoteMode ? REMOTE_LABEL[remoteMode] : null;
  const place = location?.trim() || null;

  if (mode && place) return { label: 'Where', value: `${mode} · ${place}`, long: true };
  if (mode) return { label: 'Where', value: mode };
  if (place) return { label: 'Where', value: place, long: place.length > 14 };
  return { label: 'Where', value: 'Not stated', missing: true };
}

const LEVEL_LABEL: Record<SeniorityLevel, string> = {
  intern: 'Intern',
  junior: 'Entry',
  mid: 'Mid',
  senior: 'Senior',
  staff: 'Staff',
  principal: 'Principal',
  director: 'Director',
  vp: 'VP',
  exec: 'Executive',
};

/**
 * The level the posting STATES — never one we inferred.
 *
 * Three tiers, in descending order of directness: the title's own level word,
 * then the years of experience it asks for, then nothing. Mapping years onto a
 * level was considered and rejected: the bands are not supported by the data
 * (postings asking 3-5 years carry a *senior* title 71% of the time), and
 * `experience_match` already scores that same column, so a level derived from
 * it would count one fact twice. "5+ yrs" is also simply more useful — the
 * reader can judge it against themselves, where "Mid" is our opinion.
 */
export function levelTile(
  seniorityLevel: string | null,
  yearsExperienceMin: number | null,
): FactTile {
  if (seniorityLevel && seniorityLevel in LEVEL_LABEL) {
    return { label: 'Level', value: LEVEL_LABEL[seniorityLevel as SeniorityLevel] };
  }
  if (yearsExperienceMin !== null && yearsExperienceMin > 0) {
    return { label: 'Level', value: `${yearsExperienceMin}+ yrs` };
  }
  return { label: 'Level', value: 'Not stated', missing: true };
}

export function postedTile(postedAt: string | null): FactTile {
  const age = formatAge(postedAt);
  return age === 'Date unknown'
    ? { label: 'Posted', value: 'Unknown', missing: true }
    : { label: 'Posted', value: age };
}

// ------------------------------------------------------------- requirements

export type RequirementStatus = 'met' | 'unmet' | 'unknown';

export interface RequirementRow {
  label: string;
  status: RequirementStatus;
  /** Why we said that, in the user's terms. Omitted when it adds nothing. */
  reason?: string;
}

/** What the résumé brings, for comparison. Only the fields requirements read. */
export interface CandidateProfile {
  yearsExperience: number | null;
  educationLevel: string | null;
  /** Years split by kind of work — see ResumeSignal.experience_areas. */
  experienceAreas?: { area: string; years: number }[];
  /**
   * The résumé's full text, lowercased.
   *
   * Searched rather than the parsed `skills` array, which caps at 15 entries.
   * A posting asking for NetSuite should find it in the third bullet of a role
   * from 2019 even though it never made the top-15 list.
   */
  resumeText?: string | null;
}

/**
 * Years the résumé shows in a particular area, or null when it cannot say.
 *
 * Null is a real answer and matters: it means "we cannot tell whether your
 * years are the right years", which is the state that used to be reported as
 * "met, your résumé shows 6" against a posting wanting six years of finance
 * from someone with three.
 */
export function yearsInArea(
  candidate: CandidateProfile,
  area: string | null,
): { years: number; exact: boolean } | null {
  if (!area) {
    return candidate.yearsExperience === null
      ? null
      : { years: candidate.yearsExperience, exact: true };
  }
  const areas = candidate.experienceAreas ?? [];
  if (areas.length === 0) return null;

  const direct = areas.find((a) => a.area === area);
  if (direct) return { years: direct.years, exact: true };

  // Adjacent areas count, but the row says so rather than claiming a match.
  const near = areas.find((a) => areasRelated(a.area, area));
  return near ? { years: near.years, exact: false } : { years: 0, exact: true };
}

const EDUCATION_RANK: Record<string, number> = {
  highschool: 1,
  associates: 2,
  bachelors: 3,
  masters: 4,
  phd: 5,
};

const EDUCATION_LABEL: Record<string, string> = {
  highschool: 'High school',
  associates: "Associate's",
  bachelors: "Bachelor's",
  masters: "Master's",
  phd: 'PhD',
};

const EMPLOYMENT_LABEL: Record<string, string> = {
  full_time: 'Full-time role',
  contract: 'Contract role',
  internship: 'Internship',
  part_time: 'Part-time role',
};

/**
 * The posting's stated asks, checked against the résumé.
 *
 * Source order is preserved and unmet rows are never regrouped to the top —
 * the handoff locks that, and the reasoning holds: the list reads as the
 * posting's own sequence, not as a scorecard sorted to flatter or alarm.
 *
 * Only rows with a real basis appear. A posting silent on education produces
 * no education row, because "no degree required" and "did not say" are
 * different claims and only one of them is true. `unknown` is reserved for
 * asks the posting DID state that the résumé cannot answer.
 *
 * Rows extracted from the description by `readPosting` are appended after the
 * deterministic ones, so the facts we are certain of lead.
 */
export function requirementRows(
  facts: StatedFacts | null,
  candidate: CandidateProfile,
  extracted: PostingRequirement[] = [],
): RequirementRow[] {
  if (!facts) return [];
  const rows: RequirementRow[] = [];

  // A years bar the description scoped to an area supersedes the bare number
  // the deterministic extractor pulled out, because it can be checked properly.
  const scopedYears = extracted.find((r) => r.kind === 'credential' && r.years !== null && r.area);

  if (!scopedYears && facts.yearsExperienceMin !== null && facts.yearsExperienceMin > 0) {
    const asked = facts.yearsExperienceMin;
    const has = candidate.yearsExperience;
    rows.push({
      label: `${asked}+ years experience`,
      status: has === null ? 'unknown' : has >= asked ? 'met' : 'unmet',
      reason:
        has === null
          ? 'we could not read years of experience from your résumé'
          : `your résumé shows ${has}`,
    });
  }

  if (facts.educationLevel) {
    const asked = EDUCATION_RANK[facts.educationLevel] ?? 0;
    const has = candidate.educationLevel ? (EDUCATION_RANK[candidate.educationLevel] ?? 0) : 0;
    const label = EDUCATION_LABEL[facts.educationLevel] ?? facts.educationLevel;
    // "or equivalent experience" means the degree is stated but not a gate, so
    // falling short of it is not a miss.
    const met = has >= asked || facts.educationEquivalentOk;
    rows.push({
      label: facts.educationEquivalentOk ? `${label} or equivalent` : label,
      status: has === 0 ? 'unknown' : met ? 'met' : 'unmet',
      reason:
        has === 0
          ? 'no degree found on your résumé'
          : facts.educationEquivalentOk && has < asked
            ? 'the posting accepts equivalent experience'
            : `your résumé shows ${EDUCATION_LABEL[candidate.educationLevel ?? ''] ?? 'a degree'}`,
    });
  }

  if (facts.employmentType && facts.employmentType !== 'unstated') {
    rows.push({
      label: EMPLOYMENT_LABEL[facts.employmentType] ?? facts.employmentType,
      status: 'met',
    });
  }

  if (facts.sponsorship === 'none') {
    rows.push({
      label: 'Must already be authorised to work here',
      status: 'unknown',
      reason: 'the posting does not sponsor visas',
    });
  }

  return [...rows, ...extractedRows(extracted, candidate)];
}

/**
 * Rows from what the description asked for.
 *
 * The kind decides how a miss reads, and that distinction is the whole point:
 *
 *   credential — countable, so it is met or it is not.
 *   domain     — someone who had it would show it through their employers or
 *                titles, so absence is a genuine miss.
 *   tool       — people know tools they never list, so absence is unknown and
 *                the row invites them to add it rather than ruling them out.
 */
function extractedRows(
  extracted: PostingRequirement[],
  candidate: CandidateProfile,
): RequirementRow[] {
  const text = candidate.resumeText?.toLowerCase() ?? '';
  const mentions = (label: string): boolean => {
    if (!text) return false;
    // Every significant word must appear. Requiring all of them keeps "vendor
    // management" from matching a résumé that only says "management".
    const words = label
      .toLowerCase()
      .split(/[^a-z0-9+#.]+/)
      .filter((w) => w.length > 2 && !STOP.has(w));
    return words.length > 0 && words.every((w) => text.includes(w));
  };

  return extracted.map((req) => {
    if (req.kind === 'credential' && req.years !== null) {
      const found = yearsInArea(candidate, req.area);
      const areaName = req.area ? AREA_LABELS[req.area] : null;
      const label = areaName
        ? `${req.years}+ years in ${areaName}`
        : `${req.years}+ years experience`;

      if (found === null) {
        return {
          label,
          status: 'unknown' as const,
          reason: areaName
            ? `we cannot tell how much of your experience is ${areaName}`
            : 'we could not read years of experience from your résumé',
        };
      }
      return {
        label,
        status: found.years >= req.years ? ('met' as const) : ('unmet' as const),
        reason: found.exact
          ? `your résumé shows ${found.years}`
          : `your résumé shows ${found.years} in related work`,
      };
    }

    const found = mentions(req.label);
    if (found) return { label: req.label, status: 'met' as const };

    return req.kind === 'domain'
      ? {
          label: req.label,
          status: 'unmet' as const,
          reason: 'nothing on your résumé mentions it',
        }
      : {
          label: req.label,
          status: 'unknown' as const,
          reason: 'not on your résumé — add it if you have it',
        };
  });
}

/** Words too common to carry meaning when matching a requirement to a résumé. */
const STOP = new Set([
  'and', 'the', 'for', 'with', 'you', 'your', 'our', 'are', 'has', 'have',
  'from', 'that', 'this', 'about', 'into', 'over', 'across', 'using', 'use',
  'experience', 'years', 'strong', 'plus', 'etc',
]);

/** Met count for the section aside. Derived, never stored. */
export function metCount(rows: RequirementRow[]): { met: number; total: number } {
  return { met: rows.filter((r) => r.status === 'met').length, total: rows.length };
}

// --------------------------------------------------------------- dimensions

export interface Dimension {
  label: string;
  value: number;
  weakest: boolean;
}

const DIMENSION_LABEL: Partial<Record<FeatureName, string>> = {
  title_match: 'Title',
  skills_match: 'Skills',
  experience_match: 'Experience',
  seniority_match: 'Seniority',
  salary_match: 'Salary',
  remote_match: 'Remote fit',
  location_match: 'Location',
  education_match: 'Education',
  industry_match: 'Industry',
};

/** Always shown: the two the score leans on hardest. */
const ANCHOR_DIMENSIONS: FeatureName[] = ['title_match', 'skills_match'];

/**
 * Four dimensions: the two anchors, then the two LOWEST of the rest.
 *
 * Not the two most extreme, which is what this did first. The section is
 * headed "why it ranked here", and a job scoring 88 rendered Title 100,
 * Skills 100, Salary 100 and Remote fit 100 — four perfect bars explaining a
 * twelve-point gap, with whatever caused it left off screen. Showing the
 * lowest answers the question the heading asks.
 *
 * Ranked by weighted point loss — (1 - value) x weight — not by raw value.
 * Six of the eleven features sit at a neutral 0.5 on a typical job, so "lowest
 * value" would fill both slots with neutrals and bury a dimension that is
 * genuinely dragging. Experience at 0.5 costs 0.9 weighted points; company
 * size at 0.5 costs 0.25. Only the first is worth a slot.
 *
 * Not a fixed four either: the reference's own states disagree about which
 * four they are.
 */
export function pickDimensions(features: FeatureVector | null): Dimension[] {
  if (!features) return [];

  const named = (name: FeatureName) => DIMENSION_LABEL[name];
  const loss = (n: FeatureName) => (1 - (features[n] ?? 0)) * (DEFAULT_WEIGHTS[n] ?? 0);
  const rest = (Object.keys(features) as FeatureName[])
    .filter((n) => named(n) && !ANCHOR_DIMENSIONS.includes(n))
    .sort((a, b) => loss(b) - loss(a))
    .slice(0, 2);

  const chosen = [...ANCHOR_DIMENSIONS.filter(named), ...rest];
  const values = chosen.map((name) => ({
    label: named(name) as string,
    value: Math.round((features[name] ?? 0) * 100),
    weakest: false,
  }));

  // Flag a weakest only when there is one. With every dimension equal there is
  // nothing to single out, and "weakest: title 100" is worse than silent — it
  // names a problem that does not exist.
  const min = Math.min(...values.map((v) => v.value));
  const max = Math.max(...values.map((v) => v.value));
  if (values.length > 0 && min < max) {
    const first = values.findIndex((v) => v.value === min);
    values[first].weakest = true;
  }

  return values;
}
