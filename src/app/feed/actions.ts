'use server';

import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import type { PostingRequirement } from '@/lib/jobs/read-posting';
import { createServiceClient, hasServiceRole } from '@/lib/supabase/service';
import { applyDecisionLearning } from '@/lib/matching/learning';
import { scoreNewJobsForUser } from '@/lib/matching/score';
import { claimLlmCalls, DESCRIPTION_DAILY_CALL_CAP } from '@/lib/matching/llmBudget';
import { HAIKU_MODEL, isLlmEnabled } from '@/lib/llm';
import { reformatDescription } from '@/lib/description-format';
import { stageForDecision } from '@/lib/tracker/seed';
import type { Json } from '@/lib/db';
import type { DecisionAction, DescriptionSection, MatchResult } from '@/lib/types';

export interface RecordDecisionResult {
  error: string | null;
}

/**
 * Records a decision against a job and lets the learning layer react to it.
 *
 * `decisions` is append-only (see CLAUDE.md) — this always INSERTs, never
 * updates or deletes a prior row for the same job.
 */
export async function recordDecision(
  jobId: string,
  action: DecisionAction,
  reasonTags: string[],
  notes: string,
): Promise<RecordDecisionResult> {
  if (!jobId) return { error: 'Missing job id.' };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { error: 'You must be signed in to do that.' };
  }

  const cleanTags = [...new Set(reasonTags.map((t) => t.trim()).filter(Boolean))];
  const cleanNotes = notes.trim();

  const { error: insertError } = await supabase.from('decisions').insert({
    user_id: user.id,
    job_id: jobId,
    action,
    reason_tags: cleanTags,
    notes: cleanNotes.length > 0 ? cleanNotes : null,
  });

  if (insertError) {
    return { error: `Failed to record decision: ${insertError.message}` };
  }

  try {
    await applyDecisionLearning(supabase, user.id, jobId, action);
  } catch (err) {
    return {
      error: err instanceof Error ? err.message : 'Failed to update the learning model.',
    };
  }

  await seedTrackerFromDecision(supabase, user.id, jobId, action);

  revalidatePath('/feed');
  revalidatePath('/tracker');
  return { error: null };
}

/**
 * Auto-seeds the application tracker from a save/apply decision (advance-only).
 * See docs/STRUCTURE-BUILD-SPEC.md §8. Best-effort: a failure here is logged but
 * never fails the decision itself — the decision is the primary effect, and the
 * card self-heals on the next save/apply. `approve`/`deny` don't seed.
 */
async function seedTrackerFromDecision(
  supabase: Awaited<ReturnType<typeof createClient>>,
  userId: string,
  jobId: string,
  action: DecisionAction,
): Promise<void> {
  const stage = stageForDecision(action);
  if (!stage) return;

  // 1. Create the card if absent (do nothing on an existing one)...
  const { error: insertError } = await supabase
    .from('applications')
    .upsert({ user_id: userId, job_id: jobId, stage }, { onConflict: 'user_id,job_id', ignoreDuplicates: true });

  // 2. ...then advance only. `stage < target` uses the enum's declaration order,
  // so a re-save never drags an Interview/Offer card backwards.
  const { error: advanceError } = await supabase
    .from('applications')
    .update({ stage })
    .eq('user_id', userId)
    .eq('job_id', jobId)
    .lt('stage', stage);

  const error = insertError ?? advanceError;
  if (error) {
    console.error(`[tracker] seed failed for job ${jobId}: ${error.message}`);
  }
}

export interface RefreshFeedResult {
  error: string | null;
  /** How many newly-ingested jobs were scored into this user's feed. */
  scored: number | null;
}

/**
 * Scores any jobs the worker has ingested that this user hasn't seen yet.
 *
 * Ingestion itself is the worker's job now (GitHub Actions fills the global
 * `jobs` table); the webapp owns scoring. This button just turns freshly-
 * ingested jobs into scored `job_matches` rows on demand, rather than waiting
 * for the daily cron. Uses the service-role client because scoring reads the
 * global `jobs` table, but every write is scoped to the caller's own id.
 */
export async function refreshFeed(): Promise<RefreshFeedResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: 'You must be signed in to do that.', scored: null };

  if (!hasServiceRole()) {
    return {
      error: 'Scoring is not configured on the server yet.',
      scored: null,
    };
  }

  try {
    // Scoring stays on the deterministic heuristic + learned model, even when a
    // key is present. The LLM cold-start is a marginal nudge that fades as the
    // learned model takes over, so it's not worth the cost/dependency — the key
    // powers description reformatting and resume parsing instead. Flip to
    // `isLlmEnabled()` to A/B the LLM cold-start (e.g. for first-session polish).
    const scored = await scoreNewJobsForUser(createServiceClient(), user.id, {
      useLlm: false,
      limit: 100,
    });
    revalidatePath('/feed');
    return { error: null, scored };
  } catch (err) {
    return {
      error: err instanceof Error ? err.message : 'Refresh failed.',
      scored: null,
    };
  }
}

/**
 * What the posting itself states, extracted deterministically at ingestion.
 * Every field is null/'unstated' when the posting is silent — the UI renders
 * nothing rather than asserting an absence.
 */
export interface StatedFacts {
  /** The level the TITLE stated, or null. Never inferred — see decision-card. */
  seniorityLevel: string | null;
  educationLevel: string | null;
  educationEquivalentOk: boolean;
  yearsExperienceMin: number | null;
  employmentType: string;
  sponsorship: string;
  travelRequired: boolean;
  dealbreakerFlags: string[];
}

export interface JobDetail {
  /** One or two plain sentences, from `readPosting`. Null until first read. */
  synopsis: string | null;
  /** What the posting asks for — not whether this user meets it. */
  requirements: PostingRequirement[];
  /** This user's match signals — the "why this matched" bars, chips, deal-breakers. */
  signals: MatchResult['signals'] | null;
  /** What the posting states about itself. */
  facts: StatedFacts | null;
  /** Description reorganized into clean sections (cached / LLM), or null. */
  sections: DescriptionSection[] | null;
  /** Raw description — the fallback the UI shows when `sections` is null. */
  raw: string | null;
}

const EMPTY_DETAIL: JobDetail = {
  synopsis: null,
  requirements: [],
  signals: null,
  facts: null,
  sections: null,
  raw: null,
};

/**
 * Fetches the detail for a single open job — WITHOUT touching the LLM.
 *
 * Everything here is a database read and returns in ~300ms: the user's match
 * signals, the deterministic facts, and the raw description. The reformatted
 * sections are fetched separately by `getFormattedDescription`, because
 * generating them takes 4-9 seconds (measured) and none of this should wait on
 * that. The pane renders immediately and upgrades in place. The feed list query deliberately omits
 * both `signals` and `description` — at ~8.6 MB across a full feed they made
 * every tab/filter change take seconds — so the detail pane loads them lazily
 * here, once, per opened job.
 *
 * Formatted sections are cached in `job_summaries` (computed once per job,
 * shared across users). The reform runs server-side (guarded); the cache write
 * uses the service role, so `jobs` stays ingestion-only and users can't inject
 * summary content. Returns raw text alongside so the UI can fall back when the
 * LLM is disabled or the reform fails.
 */
export async function getJobDetail(jobId: string): Promise<JobDetail> {
  if (!jobId) return EMPTY_DETAIL;

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return EMPTY_DETAIL;

  // This user's match signals for the job (scoped by user_id; RLS enforces it).
  const { data: match } = await supabase
    .from('job_matches')
    .select('signals')
    .eq('user_id', user.id)
    .eq('job_id', jobId)
    .maybeSingle();
  const signals = (match?.signals as unknown as MatchResult['signals']) ?? null;

  // The stated facts and the description come from the same row, so they're
  // read together — the facts are cheap columns, not another round trip.
  const { data: job } = await supabase
    .from('jobs')
    .select(
      'description, synopsis, requirements, seniority_level, education_level, education_equivalent_ok, years_experience_min, employment_type, sponsorship, travel_required, dealbreaker_flags',
    )
    .eq('id', jobId)
    .maybeSingle();

  const facts: StatedFacts | null = job
    ? {
        seniorityLevel: job.seniority_level,
        educationLevel: job.education_level,
        educationEquivalentOk: job.education_equivalent_ok,
        yearsExperienceMin: job.years_experience_min,
        employmentType: job.employment_type,
        sponsorship: job.sponsorship,
        travelRequired: job.travel_required,
        dealbreakerFlags: job.dealbreaker_flags ?? [],
      }
    : null;

  // Sections the LLM already produced are a cheap read, so a cache hit still
  // renders formatted on first paint. A miss simply returns null and the
  // client asks for them separately.
  const { data: cached } = await supabase
    .from('job_summaries')
    .select('sections')
    .eq('job_id', jobId)
    .maybeSingle();

  return {
    synopsis: job?.synopsis ?? null,
    requirements: (job?.requirements as unknown as PostingRequirement[]) ?? [],
    signals,
    facts,
    sections: (cached?.sections as unknown as DescriptionSection[]) ?? null,
    raw: job?.description ?? null,
  };
}

/**
 * The reformatted description, generating it if this job has never been opened.
 *
 * Split out of `getJobDetail` because it is slow — 4 to 9 seconds, measured,
 * dominated by the model writing the reorganized text back out. Nothing else in
 * the pane should block on it: the facts are deterministic and the raw text is
 * already in hand, so both render while this is still in flight.
 *
 * Returns null when the LLM is off, the budget is spent, or the reform fails —
 * the caller keeps showing the raw description, which is a fine outcome rather
 * than an error.
 */
export async function getFormattedDescription(
  jobId: string,
): Promise<DescriptionSection[] | null> {
  if (!jobId) return null;

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;

  const { data: cached } = await supabase
    .from('job_summaries')
    .select('sections')
    .eq('job_id', jobId)
    .maybeSingle();
  if (cached?.sections) return cached.sections as unknown as DescriptionSection[];

  if (!isLlmEnabled() || !hasServiceRole()) return null;

  const { data: job } = await supabase
    .from('jobs')
    .select('description')
    .eq('id', jobId)
    .maybeSingle();
  const raw = job?.description ?? null;
  if (!raw) return null;

  // Spend is capped per user per day. Every uncached open costs a Haiku call,
  // and any signed-in user can enumerate the whole `jobs` table, so this is the
  // only thing bounding an account's bill on this path. The claim goes through
  // the service-role client because `claim_llm_calls` has EXECUTE revoked from
  // `authenticated` — a user cannot raise their own cap.
  const service = createServiceClient();
  const granted = await claimLlmCalls(service, user.id, 1, DESCRIPTION_DAILY_CALL_CAP);
  if (granted < 1) return null;

  const sections = await reformatDescription(raw);
  if (!sections) return null;

  const { error } = await service
    .from('job_summaries')
    .insert({ job_id: jobId, sections: sections as unknown as Json, model: HAIKU_MODEL });
  // A unique-violation means a concurrent open cached it first — not an error.
  if (error && error.code !== '23505') {
    console.error(`[feed] caching formatted description failed: ${error.message}`);
  }

  return sections;
}
