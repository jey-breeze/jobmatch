/**
 * Pure logic behind the job decision card. No I/O, no JSX.
 *
 * The card is a decision surface, not a job posting: the user chooses apply /
 * save / deny in about thirty seconds and never reads the description here.
 * That makes every value on it load-bearing, so the rules for deriving them
 * live in one tested place rather than inside the markup.
 */

import type { FeatureName, FeatureVector, PlaceFit, SeniorityLevel } from '@/lib/types';
import { DEFAULT_WEIGHTS } from '@/lib/matching/heuristic';
import { formatAge } from './format';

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

/**
 * Work mode and place, in that order — the mode decides whether place matters.
 * The label says when the place isn't one the user chose, or can't be told.
 */
export function whereTile(location: string | null, remoteMode: string | null, fit?: PlaceFit): FactTile {
  const mode = remoteMode ? REMOTE_LABEL[remoteMode] : null;
  const place = location?.trim() || null;
  const label = fit === 'outside' ? 'Not your location' : fit === 'unclear' && (place || mode) ? 'Where · unclear' : 'Where';

  if (mode && place) return { label, value: `${mode} · ${place}`, long: true };
  if (mode) return { label, value: mode };
  if (place) return { label, value: place, long: place.length > 14 };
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

// The requirement checklist moved to src/lib/matching/requirements.ts so the
// scorer reads exactly the same rows the card shows. Re-exported here so the
// card and its tests keep importing from one place.
export {
  metCount,
  requirementRows,
  yearsInArea,
  type CandidateProfile,
  type RequirementRow,
  type RequirementStatus,
} from '@/lib/matching/requirements';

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
