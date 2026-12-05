import 'server-only';

import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/db';
import { isLlmEnabled } from '@/lib/llm';
import { boardFromUrl } from '@/lib/ingestion/board-url';
import { captureJob, hasEdits, urlLookupVariants, type CaptureEdits, type CaptureFailure } from '@/lib/ingestion/capture';
import { fingerprint } from '@/lib/ingestion/normalize';
import { upsertJobs } from '@/lib/ingestion/runner';
import { scoreJobWithLlm } from '@/lib/matching/llm';
import { claimLlmCalls, EXTENSION_DAILY_CALL_CAP } from '@/lib/matching/llmBudget';
import { computeMatch, loadMatchProfile, loadScoringState } from '@/lib/matching/score';
import { CAPTURED_ORIGIN, type IngestedJob, type Job } from '@/lib/types';
import type { RawPage } from './page-job';
import type { CaptureSaved, FeedStatus } from './protocol';

/**
 * Save a job from the extension into the user's feed (extension plan Step 1.4).
 *
 *   1. Read the page into an IngestedJob (`captureJob`: known-ATS API, then
 *      JSON-LD, then page text with a budgeted LLM pass).
 *   2. Find the job if Weavio already has it: by URL first, since a feed and a
 *      page can name the same posting differently (USAJOBS' JSON-LD names a
 *      sub-office where the feed names the agency), then by fingerprint.
 *   3. Otherwise insert it through `upsertJobs`, the same path ingestion uses.
 *   4. Score it for this user alone and write their job_matches row, which is
 *      what puts it in their feed. Captured jobs are private (CAPTURED_ORIGIN),
 *      so no other user is ever scored against one.
 *   5. Queue the employer's board for discovery when the posting is on a
 *      Greenhouse, Lever or Ashby board Weavio doesn't import yet (Step 1.7).
 *      Once promoted, every user gets that employer's jobs through the feeds,
 *      and the next import replaces this private capture with the listing.
 *
 * Runs with the service client (jobs is service-role only); every per-user
 * read and write is scoped to `userId`, which came from the extension token.
 */

type ServiceClient = SupabaseClient<Database>;

export type SavedCapture = CaptureSaved;

/** Claims one LLM call from the user's daily budget, only when a key exists. */
export function llmClaimer(supabase: ServiceClient, userId: string) {
  return async (): Promise<boolean> => {
    if (!isLlmEnabled()) return false;
    const claim = await claimLlmCalls(supabase, userId, 1, EXTENSION_DAILY_CALL_CAP);
    if (claim.error) console.error(`[ext-capture] LLM claim failed for ${userId}: ${claim.error}`);
    return claim.granted > 0;
  };
}

interface ExistingJob {
  id: string;
  source_type: string;
  title: string;
  company: string;
  location: string | null;
}

const EXISTING_COLUMNS = 'id, source_type, title, company, location';

/**
 * `corrected`: the person fixed the title, employer or location. Then an
 * earlier private capture of the same address isn't reused, since it may be
 * the misreading they're correcting (and another person's capture must not
 * change). A feed's listing still is: its data stands for everyone.
 */
async function findExistingJob(
  supabase: ServiceClient,
  job: IngestedJob,
  pageUrl: string,
  corrected = false,
): Promise<ExistingJob | null> {
  const byUrl = await supabase
    .from('jobs')
    .select(`${EXISTING_COLUMNS}, is_open`)
    .in('url', urlLookupVariants(job.url, pageUrl))
    // A feed's row over a capture's, and an open row over a closed one.
    .order('is_open', { ascending: false })
    .limit(5);
  if (byUrl.error) throw new Error(`job lookup by URL failed: ${byUrl.error.message}`);
  const rows = (byUrl.data ?? []).filter((r) => !corrected || r.source_type !== CAPTURED_ORIGIN);
  const found = rows.find((r) => r.source_type !== CAPTURED_ORIGIN) ?? rows[0];
  if (found) return found;

  const byFingerprint = await supabase
    .from('jobs')
    .select(EXISTING_COLUMNS)
    .eq('fingerprint', fingerprint(job))
    .maybeSingle();
  if (byFingerprint.error) throw new Error(`job lookup by fingerprint failed: ${byFingerprint.error.message}`);
  return byFingerprint.data;
}

async function insertCapturedJob(supabase: ServiceClient, job: IngestedJob): Promise<string> {
  await upsertJobs(supabase, [job], null);
  // ingest_jobs returns a count, not ids; the fingerprint is the key.
  const { data, error } = await supabase
    .from('jobs')
    .select('id')
    .eq('fingerprint', fingerprint(job))
    .maybeSingle();
  if (error) throw new Error(`reading the saved job failed: ${error.message}`);
  if (!data) throw new Error('the saved job was not found after insert');
  return data.id;
}

/**
 * The user's score for the job, written to their job_matches row. `rescore`:
 * compute it again even when they already have one (the job's details just
 * changed); otherwise an existing score is kept, so a re-save doesn't move it.
 */
async function scoreForUser(
  supabase: ServiceClient,
  userId: string,
  jobId: string,
  claimLlm: () => Promise<boolean>,
  rescore = false,
): Promise<number | null> {
  const { data: existing, error: matchError } = await supabase
    .from('job_matches')
    .select('score')
    .eq('user_id', userId)
    .eq('job_id', jobId)
    .maybeSingle();
  if (matchError) throw new Error(`reading the match failed: ${matchError.message}`);
  // Already in their feed: keep the score they have been seeing.
  if (existing && !rescore) return existing.score;

  const [matchProfile, state, { data: jobRow, error: jobError }] = await Promise.all([
    loadMatchProfile(supabase, userId),
    loadScoringState(supabase, userId),
    supabase.from('jobs').select('*').eq('id', jobId).single(),
  ]);
  if (jobError) throw new Error(`reading the job to score failed: ${jobError.message}`);
  if (!matchProfile) return null;

  const job = jobRow as unknown as Job;
  const coldStart = (await claimLlm()) ? await scoreJobWithLlm(job, matchProfile) : null;
  const result = computeMatch(job, matchProfile, state, coldStart);

  const { error } = await supabase.from('job_matches').upsert(
    {
      user_id: userId,
      job_id: jobId,
      score: result.score,
      reasoning: result.reasoning,
      signals: result.signals as unknown as Database['public']['Tables']['job_matches']['Insert']['signals'],
      scored_by: result.scored_by,
      model: coldStart?.model ?? null,
    },
    { onConflict: 'user_id,job_id' },
  );
  if (error) throw new Error(`saving the match failed: ${error.message}`);
  return result.score;
}

/** Score the job again for this user after its details changed (lib/ext/edit-job.ts). */
export function rescoreForUser(
  supabase: ServiceClient,
  userId: string,
  jobId: string,
  claimLlm: () => Promise<boolean>,
): Promise<number | null> {
  return scoreForUser(supabase, userId, jobId, claimLlm, true);
}

const FEED_STATUSES: readonly string[] = ['pending', 'save', 'applied', 'deny'] satisfies FeedStatus[];

/**
 * The job's status in the user's feed (read from job_feed, never recomputed)
 * and its tracker stage, so the popup can say where it already stands.
 */
async function whereItStands(
  supabase: ServiceClient,
  userId: string,
  jobId: string,
): Promise<Pick<CaptureSaved, 'status' | 'trackerStage'>> {
  const [feed, card] = await Promise.all([
    supabase.from('job_feed').select('status').eq('user_id', userId).eq('job_id', jobId).maybeSingle(),
    supabase.from('applications').select('stage').eq('user_id', userId).eq('job_id', jobId).maybeSingle(),
  ]);
  if (feed.error) throw new Error(`reading the job's status failed: ${feed.error.message}`);
  if (card.error) throw new Error(`reading the tracker card failed: ${card.error.message}`);
  const raw = feed.data?.status ?? 'pending';
  return {
    status: FEED_STATUSES.includes(raw) ? (raw as FeedStatus) : 'pending',
    trackerStage: card.data?.stage ?? null,
  };
}

/**
 * Queue the board behind a captured posting for the worker's discovery pass.
 * Best effort: the user's save has already succeeded and must not fail over
 * this. The RPC skips boards discovery already knows, and records no user.
 */
async function queueEmployerBoard(supabase: ServiceClient, urls: string[]): Promise<void> {
  const board = urls.map(boardFromUrl).find((b) => b !== null);
  if (!board) return;
  const { error } = await supabase.rpc('queue_board_candidate', { p_platform: board.platform, p_slug: board.slug });
  if (error) console.error(`[ext-capture] queuing board ${board.platform}:${board.slug} failed: ${error.message}`);
}

export async function saveCapture(
  supabase: ServiceClient,
  userId: string,
  raw: RawPage,
  edits: CaptureEdits | null = null,
): Promise<SavedCapture | CaptureFailure> {
  const claimLlm = llmClaimer(supabase, userId);
  const captured = await captureJob(raw, claimLlm, fetch, edits);
  if (!captured.ok) return captured;

  const existing = await findExistingJob(supabase, captured.job, raw.url, hasEdits(edits));
  let jobId: string;
  if (!existing) {
    jobId = await insertCapturedJob(supabase, captured.job);
  } else {
    jobId = existing.id;
    // A recapture: the user just saw the posting live, so keep it open. A
    // feed's row is left alone; its own feed decides when it closes.
    if (existing.source_type === CAPTURED_ORIGIN) {
      const { error } = await supabase
        .from('jobs')
        .update({ last_seen_at: new Date().toISOString(), is_open: true })
        .eq('id', jobId)
        .eq('source_type', CAPTURED_ORIGIN);
      if (error) console.error(`[ext-capture] refreshing captured job ${jobId} failed: ${error.message}`);
    }
  }

  const score = await scoreForUser(supabase, userId, jobId, claimLlm);
  const { status, trackerStage } = await whereItStands(supabase, userId, jobId);
  await queueEmployerBoard(supabase, [raw.url, captured.job.url]);
  // What the feed will show: the stored row when Weavio already had the job.
  const shown = existing ?? captured.job;

  return {
    ok: true,
    jobId,
    score,
    alreadyExisted: Boolean(existing),
    title: shown.title,
    company: shown.company,
    location: shown.location,
    looksLikeJob: captured.looksLikeJob,
    extraction: captured.extraction,
    status,
    trackerStage,
  };
}
