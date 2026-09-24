'use server';

import { revalidatePath } from 'next/cache';
import { createClient, getUser } from '@/lib/supabase/server';
import { createServiceClient, hasServiceRole } from '@/lib/supabase/service';
import { scoreNewJobsForUser } from '@/lib/matching/score';
import { getMatchCounts, type CountFilter, type MatchCounts } from '@/lib/onboarding/counts';
import { detectDealbreakers, extractFeatures } from '@/lib/matching/features';
import { DEFAULT_WEIGHTS, scoreWithWeights } from '@/lib/matching/heuristic';
import { CAPTURED_ORIGIN, EMPTY_RESUME_SIGNAL, type Job, type Profile, type ResumeSignal } from '@/lib/types';
import type { Database } from '@/lib/db';
import { STRONG_SCORE } from '@/components/ui';

type ProfileUpdate = Database['public']['Tables']['profiles']['Update'];

/**
 * Server actions for the live onboarding panel.
 *
 * The panel refetches on every answer (debounced client-side), so both of
 * these must stay cheap. Counts go through an indexed RPC; the preview scores
 * a small candidate set in memory rather than the whole table.
 */

export interface PanelData {
  counts: MatchCounts | null;
  preview: PreviewMatch | null;
}

export interface PreviewMatch {
  title: string;
  company: string;
  location: string | null;
  remoteMode: string | null;
  salaryMin: number | null;
  salaryMax: number | null;
  /** Real heuristic score, 0-100 — never a placeholder. */
  score: number;
}

/** How many recent title matches to score for the preview card. */
const PREVIEW_CANDIDATES = 40;

/**
 * Most jobs the panel will score for one refresh.
 *
 * Scoring happens here rather than in SQL so there is one scorer, but that
 * means every scored row crosses the wire. A filter can be enormous — "%
 * engineer %" matches 25k postings — and no count is worth shipping that. Past
 * the cap the panel reports no strong count at all and its copy already says
 * "Broad — keep narrowing", which is the honest answer and the one that moves
 * the user toward a usable filter.
 */
const SCORE_CAP = 2000;

/** PostgREST caps a single response; pages stay under it deliberately. */
const SCORE_PAGE = 1000;

/**
 * Columns the scorer needs. Notably NOT `description`: it is the largest
 * column by far (~4.8KB a row) and the only feature that reads it is the
 * résumé-skills overlap, which this count deliberately leaves out — see
 * `strongCount`. Dealbreakers read the stored flags instead of rescanning
 * prose, so nothing else here needs the text.
 */
const SCORING_COLUMNS =
  'id, title, company, location, remote_mode, salary_min, salary_max, source_type, posted_at, dealbreaker_flags, education_level, education_equivalent_ok, years_experience_min' as const;

/**
 * Counts for the panel, plus the single best match to preview.
 *
 * The preview's percentage is computed with the same deterministic scorer the
 * feed uses, over a partial profile built from the answers so far — the
 * handoff is explicit that every number on screen is real, so a hardcoded
 * "92%" was not an option. It is a genuine score against genuine data; it
 * simply has no learned weights behind it yet.
 */
export async function getPanelData(
  filter: CountFilter,
  signal: ResumeSignal | null,
): Promise<PanelData> {
  const user = await getUser();
  if (!user) return { counts: null, preview: null };

  const supabase = await createClient();

  const [counts, preview, strong] = await Promise.all([
    getMatchCounts(supabase, filter),
    getPreviewMatch(supabase, filter, signal),
    getStrongCount(supabase, filter, signal),
  ]);

  // "Strong" is a score threshold, so it comes from the scorer, not the count
  // RPC. The RPC still returns a `strong` column; it is ignored here and
  // should be dropped once nothing reads it, rather than left as a second
  // answer to the same question.
  return { counts: counts ? { ...counts, strong } : null, preview };
}

/** The slice of PostgREST's builder this needs, kept self-referential so the
 *  concrete builder type flows straight through. */
interface PanelQuery<Q> {
  or(filter: string): Q;
  not(column: string, operator: string, value: unknown): Q;
}

/**
 * The panel's filter, expressed once.
 *
 * Both the preview and the strong count run against this, and it mirrors the
 * WHERE clause in `onboarding_counts`. Three readings of the same question
 * that disagree would be worse than no number at all — the panel would show a
 * "strong" count larger than the total it sits under.
 *
 * Successive `.or()` calls are AND'd by PostgREST, so each block narrows.
 */
function applyPanelFilters<Q extends PanelQuery<Q>>(query: Q, filter: CountFilter): Q {
  // Job titles are user-entered and PostgREST's or() is comma/paren
  // delimited, so a stray character would change the filter's meaning rather
  // than fail loudly. Strip: no real job title needs these.
  const clean = (v: string) => v.replace(/[(),*]/g, ' ').trim();

  let q = query;

  const titles = filter.titles.map(clean).filter(Boolean);
  if (titles.length > 0) q = q.or(titles.map((t) => `title.ilike.%${t}%`).join(','));

  // Remote is reachable from anywhere, so naming a city never excludes it.
  const places = filter.locations.map(clean).filter(Boolean);
  if (places.length > 0) {
    q = q.or(['remote_mode.eq.remote', ...places.map((l) => `location.ilike.%${l}%`)].join(','));
  }

  const modes = filter.remoteModes.map(clean).filter(Boolean);
  if (modes.length > 0) q = q.or(`remote_mode.is.null,remote_mode.in.(${modes.join(',')})`);

  // A floor filters, but never on a posting that states no pay — that is a
  // silence, not a low number. `hideUnlisted` is the separate, explicit choice.
  if (filter.salaryFloor !== null) {
    q = q.or(`salary_max.is.null,salary_max.gte.${filter.salaryFloor}`);
  }
  if (filter.hideUnlisted) q = q.not('salary_max', 'is', null);

  if (filter.dealbreakers.length > 0) {
    q = q.not('dealbreaker_flags', 'ov', `{${filter.dealbreakers.join(',')}}`);
  }

  // Captured jobs are private to whoever captured them (see CAPTURED_ORIGIN).
  q = q.not('source_type', 'eq', CAPTURED_ORIGIN);

  return q;
}

/**
 * How many of the filtered jobs would score as strong fits.
 *
 * "Fit" means the score, so this runs the real scorer rather than a proxy —
 * an earlier version counted level agreement, which is not what the label
 * says. Scoring in TypeScript keeps one implementation: reproducing the
 * weighted feature model in SQL would be a second definition, free to drift
 * from the one the feed actually uses.
 *
 * The résumé's skills are deliberately withheld. That feature is the only one
 * needing the job description, and shipping descriptions costs ~3.8MB per
 * refresh on a screen retriggered by every chip tap. Measured against 400 real
 * matches, holding skills neutral moves a score by 2.8 points on average and
 * changes this count by about 3% — 127 strong versus 123. The feed's own
 * scores are unaffected; they are computed where the description is already
 * loaded. Passing an empty skills list is what makes the scorer return its
 * neutral 0.5 rather than penalising every job for a match it cannot see.
 *
 * Returns null when the filter is too broad to score honestly.
 */
async function getStrongCount(
  supabase: Awaited<ReturnType<typeof createClient>>,
  filter: CountFilter,
  signal: ResumeSignal | null,
): Promise<number | null> {
  if (filter.titles.filter((t) => t.trim().length > 0).length === 0) return null;

  const profile = partialProfile(filter);
  const matchProfile = {
    profile,
    resume: { ...EMPTY_RESUME_SIGNAL, ...(signal ?? {}), skills: [] },
  };

  let strong = 0;
  for (let from = 0; from < SCORE_CAP; from += SCORE_PAGE) {
    const to = Math.min(from + SCORE_PAGE, SCORE_CAP) - 1;
    const query = applyPanelFilters(
      supabase.from('jobs').select(SCORING_COLUMNS).eq('is_open', true),
      filter,
    );

    // Ordered because the pages must partition the set: PostgREST gives no
    // stable order otherwise, so a second page could repeat or skip rows and
    // the count would be quietly wrong rather than obviously broken.
    const { data, error } = await query.order('id', { ascending: true }).range(from, to);
    if (error) {
      console.error(`[onboarding] strong count failed: ${error.message}`);
      return null;
    }
    if (!data || data.length === 0) return strong;

    for (const row of data) {
      // `description` is absent by design; the skills feature is the only one
      // that would read it and it is neutralised above.
      const job = { ...row, description: null } as unknown as Job;
      const features = extractFeatures(job, matchProfile);
      const dealbreakers = detectDealbreakers(job, profile);
      const { score } = scoreWithWeights(features, DEFAULT_WEIGHTS, dealbreakers);
      if (score >= STRONG_SCORE) strong++;
    }

    // A short page means the filter is exhausted; a full last page means we
    // hit the cap with more behind it, which we cannot count honestly.
    if (data.length < to - from + 1) return strong;
  }

  return null;
}

async function getPreviewMatch(
  supabase: Awaited<ReturnType<typeof createClient>>,
  filter: CountFilter,
  signal: ResumeSignal | null,
): Promise<PreviewMatch | null> {
  if (filter.titles.filter((t) => t.trim().length > 0).length === 0) return null;

  // Same filter as the count and the strong count — the card must not offer a
  // role the numbers above it have excluded.
  const query = applyPanelFilters(
    supabase
      .from('jobs')
      .select(
        'id, title, company, location, remote_mode, salary_min, salary_max, description, source_type, posted_at, dealbreaker_flags, education_level, education_equivalent_ok, years_experience_min',
      )
      .eq('is_open', true),
    filter,
  );

  const { data, error } = await query
    .order('posted_at', { ascending: false, nullsFirst: false })
    .limit(PREVIEW_CANDIDATES);

  if (error || !data || data.length === 0) return null;

  const profile = partialProfile(filter);
  const matchProfile = { profile, resume: signal ?? { ...EMPTY_RESUME_SIGNAL } };

  let best: { job: (typeof data)[number]; score: number } | null = null;
  for (const job of data) {
    const features = extractFeatures(job as unknown as Job, matchProfile);
    const dealbreakers = detectDealbreakers(job as unknown as Job, profile);
    const { score } = scoreWithWeights(features, DEFAULT_WEIGHTS, dealbreakers);
    if (!best || score > best.score) best = { job, score };
  }

  if (!best) return null;

  return {
    title: best.job.title,
    company: best.job.company,
    location: best.job.location,
    remoteMode: best.job.remote_mode,
    salaryMin: best.job.salary_min,
    salaryMax: best.job.salary_max,
    score: best.score,
  };
}

/**
 * The answers so far, shaped as a Profile so the real scorer can consume them.
 * Fields onboarding hasn't asked about yet stay empty, which the scorer treats
 * as "unknown" (a neutral mid value) rather than as a negative.
 */
function partialProfile(filter: CountFilter): Profile {
  return {
    id: 'onboarding-preview',
    email: null,
    full_name: null,
    target_titles: filter.titles,
    // These are answers the user has already given. Discarding them made every
    // panel score lower than the same job would score in the feed — enough
    // that at the app's own "Strong" bar of 75 the count was zero for every
    // filter, which read as "nothing fits you" rather than "we have not asked
    // you enough yet".
    seniority: filter.seniority as Profile['seniority'],
    industries: filter.industries,
    locations: filter.locations,
    remote_modes: filter.remoteModes as Profile['remote_modes'],
    min_salary: filter.target,
    salary_currency: 'USD',
    company_sizes: [],
    dealbreakers: filter.dealbreakers as Profile['dealbreakers'],
    onboarding_completed_at: null,
  };
}

/**
 * Persists the answers gathered so far.
 *
 * The handoff requires the flow be resumable: "every answer persists
 * immediately". So this is called as the user leaves each screen rather than
 * batched at the end — someone who closes the tab on screen 04 comes back to
 * screen 04, not to screen 01 with an empty form.
 *
 * Writes go through the user's own session, so RLS scopes them to their row;
 * there is no user id parameter to get wrong.
 *
 * Partial by design: each screen sends only what it owns, and `onboarding_step`
 * records where to resume. Unknown values are rejected by the CHECK constraints
 * on `profiles` rather than trusted from the client.
 */
export interface AnswerPatch {
  titles?: string[];
  seniority?: string[];
  locations?: string[];
  industries?: string[];
  remoteModes?: string[];
  intent?: string;
  resumeSourced?: string[];
  /** Ranking target in DOLLARS. Stored in min_salary, which the scorer already
   *  treats as a ranking input and never as a filter. */
  target?: number | null;
  /** Hard floor in DOLLARS — the only pay control that filters. */
  salaryFloor?: number | null;
  salaryFloorEnabled?: boolean;
  unlistedPay?: string;
  dealbreakers?: string[];
  step?: number;
}

export async function saveAnswers(patch: AnswerPatch): Promise<{ error: string | null }> {
  const user = await getUser();
  if (!user) return { error: 'Your session expired. Please sign in again.' };

  const update: ProfileUpdate = {};
  if (patch.titles) update.target_titles = patch.titles;
  if (patch.seniority) update.seniority = patch.seniority as ProfileUpdate['seniority'];
  if (patch.locations) update.locations = patch.locations;
  if (patch.industries) update.industries = patch.industries;
  if (patch.remoteModes) update.remote_modes = patch.remoteModes as ProfileUpdate['remote_modes'];
  if (patch.intent) update.intent = patch.intent as ProfileUpdate['intent'];
  if (patch.target !== undefined) update.min_salary = patch.target;
  if (patch.salaryFloor !== undefined) update.salary_floor = patch.salaryFloor;
  if (patch.salaryFloorEnabled !== undefined) update.salary_floor_enabled = patch.salaryFloorEnabled;
  if (patch.unlistedPay) update.unlisted_pay = patch.unlistedPay as ProfileUpdate['unlisted_pay'];
  if (patch.dealbreakers) update.dealbreakers = patch.dealbreakers as ProfileUpdate['dealbreakers'];
  if (patch.resumeSourced) update.resume_sourced = patch.resumeSourced;
  if (patch.step !== undefined) update.onboarding_step = patch.step;

  if (Object.keys(update).length === 0) return { error: null };

  const supabase = await createClient();
  const { error } = await supabase.from('profiles').update(update).eq('id', user.id);

  if (error) {
    // Surfaced, never swallowed — but the caller lets the user continue: a
    // failed save should not trap someone mid-flow.
    console.error(`[onboarding] saving answers failed: ${error.message}`);
    return { error: error.message };
  }

  return { error: null };
}

/**
 * Finishes onboarding: saves the last answers, marks the profile complete, and
 * scores the user's first batch of matches.
 *
 * All three in one action, in that order, because the order matters:
 *
 *  - Saving must precede scoring. `saveAnswers` is called fire-and-forget as
 *    the user moves between screens, so finishing separately could score
 *    against a profile whose last screen hadn't landed yet.
 *  - Scoring must happen at all. Nothing else populated `job_matches` for a new
 *    user — the feed's Refresh button and the nightly cron were the only
 *    callers — so finishing onboarding dropped people onto an empty feed after
 *    screen 07 had just told them how many matches they had. They had to press
 *    Refresh to see the list they'd been promised.
 *
 * Scoring is deterministic (heuristic + learned, no LLM), so this costs nothing
 * and takes about a second for the first hundred jobs.
 */
export async function finishOnboarding(
  patch: AnswerPatch = {},
): Promise<{ error: string | null; scored: number }> {
  const user = await getUser();
  if (!user) return { error: 'Your session expired. Please sign in again.', scored: 0 };

  // 1. Last answers first, so scoring sees the finished profile.
  const saved = await saveAnswers(patch);
  if (saved.error) return { error: saved.error, scored: 0 };

  const supabase = await createClient();
  const { error } = await supabase
    .from('profiles')
    .update({ onboarding_completed_at: new Date().toISOString(), onboarding_step: 7 })
    .eq('id', user.id);

  if (error) {
    console.error(`[onboarding] completing failed: ${error.message}`);
    return { error: error.message, scored: 0 };
  }

  // 2. Fill the feed. Uses the service role because scoring reads the global
  //    `jobs` table, but every write is scoped to this user's id.
  let scored = 0;
  if (hasServiceRole()) {
    try {
      scored = await scoreNewJobsForUser(createServiceClient(), user.id, {
        useLlm: false,
        limit: 100,
      });
    } catch (err) {
      // A scoring failure must not block finishing — the feed's Refresh button
      // and the nightly cron both still populate it.
      console.error('[onboarding] first-run scoring failed', err);
    }
  }

  revalidatePath('/feed');
  return { error: null, scored };
}
