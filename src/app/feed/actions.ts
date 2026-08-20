'use server';

import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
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

export interface JobDetail {
  /** This user's match signals — the "why this matched" bars, chips, deal-breakers. */
  signals: MatchResult['signals'] | null;
  /** Description reorganized into clean sections (cached / LLM), or null. */
  sections: DescriptionSection[] | null;
  /** Raw description — the fallback the UI shows when `sections` is null. */
  raw: string | null;
}

const EMPTY_DETAIL: JobDetail = { signals: null, sections: null, raw: null };

/**
 * Fetches the heavy detail for a single open job: the user's match signals plus
 * the reformatted (or raw) description. The feed list query deliberately omits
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

  // Cached formatted sections? A hit needs no raw text and no LLM call.
  const { data: cached } = await supabase
    .from('job_summaries')
    .select('sections')
    .eq('job_id', jobId)
    .maybeSingle();
  if (cached?.sections) {
    return { signals, sections: cached.sections as unknown as DescriptionSection[], raw: null };
  }

  // No cached sections — load the raw description (fallback + LLM input).
  const { data: job } = await supabase
    .from('jobs')
    .select('description')
    .eq('id', jobId)
    .maybeSingle();
  const raw = job?.description ?? null;

  if (!isLlmEnabled() || !raw || !hasServiceRole()) {
    return { signals, sections: null, raw };
  }

  // Spend is capped per user per day. Every uncached job open costs a Haiku
  // call, and any signed-in user can enumerate the whole `jobs` table, so this
  // is the only thing bounding an account's Anthropic bill on this path. The
  // claim goes through the service-role client because `claim_llm_calls` has
  // EXECUTE revoked from `authenticated` — a user cannot raise their own cap.
  // Granted 0 (cap reached, or the RPC failed) falls back to the raw text.
  const service = createServiceClient();
  const granted = await claimLlmCalls(service, user.id, 1, DESCRIPTION_DAILY_CALL_CAP);
  if (granted < 1) return { signals, sections: null, raw };

  const sections = await reformatDescription(raw);
  if (!sections) return { signals, sections: null, raw };

  const { error } = await service
    .from('job_summaries')
    .insert({ job_id: jobId, sections: sections as unknown as Json, model: HAIKU_MODEL });
  // A unique-violation means a concurrent open cached it first — not an error.
  if (error && error.code !== '23505') {
    console.error(`[feed] caching formatted description failed: ${error.message}`);
  }

  return { signals, sections, raw };
}
