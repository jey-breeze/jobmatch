'use server';

import { revalidatePath } from 'next/cache';
import { createClient, getUser } from '@/lib/supabase/server';
import { createServiceClient, hasServiceRole } from '@/lib/supabase/service';
import { scoreNewJobsForUser } from '@/lib/matching/score';
import { getMatchCounts, type CountFilter, type MatchCounts } from '@/lib/onboarding/counts';
import { detectDealbreakers, extractFeatures } from '@/lib/matching/features';
import { DEFAULT_WEIGHTS, scoreWithWeights } from '@/lib/matching/heuristic';
import { EMPTY_RESUME_SIGNAL, type Job, type Profile, type ResumeSignal } from '@/lib/types';
import type { Database } from '@/lib/db';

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

  const [counts, preview] = await Promise.all([
    getMatchCounts(supabase, filter),
    getPreviewMatch(supabase, filter, signal),
  ]);

  return { counts, preview };
}

async function getPreviewMatch(
  supabase: Awaited<ReturnType<typeof createClient>>,
  filter: CountFilter,
  signal: ResumeSignal | null,
): Promise<PreviewMatch | null> {
  const titles = filter.titles.filter((t) => t.trim().length > 0);
  if (titles.length === 0) return null;

  // One indexed ILIKE per title, OR'd — the same shape the count RPC uses, and
  // the only form the trigram index applies to.
  const orFilter = titles
    // PostgREST's or() is comma-separated and paren-delimited, so a title
    // containing either would change the filter's meaning. Strip rather than
    // escape: these are job titles, and no real one needs those characters.
    .map((t) => t.replace(/[(),*]/g, ' ').trim())
    .filter(Boolean)
    .map((t) => `title.ilike.%${t}%`)
    .join(',');

  if (!orFilter) return null;

  let query = supabase
    .from('jobs')
    .select('id, title, company, location, remote_mode, salary_min, salary_max, description, source_type, posted_at, fingerprint, first_seen_at, salary_currency')
    .eq('is_open', true)
    .or(orFilter);

  // The preview has to obey Where for the same reason the count does. Without
  // this it filtered on title alone, so a user who had named Portland and
  // nothing else was shown a role in Montreal as their best match — the screen
  // contradicting the answer the user had just given it on the same screen.
  //
  // Reachability matches the count RPC exactly: remote, or in a named place.
  // Successive .or() calls are AND'd by PostgREST, so this narrows the title
  // filter rather than widening it.
  const places = filter.locations
    .map((l) => l.replace(/[(),*]/g, ' ').trim())
    .filter(Boolean);
  if (places.length > 0) {
    query = query.or(
      ['remote_mode.eq.remote', ...places.map((l) => `location.ilike.%${l}%`)].join(','),
    );
  }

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
    seniority: [],
    industries: [],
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
