import 'server-only';

import { z } from 'zod';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/db';
import { HAIKU_MODEL, isLlmEnabled, structured } from '@/lib/llm';
import { claimLlmCalls, REQUIREMENT_JUDGE_DAILY_CALL_CAP } from '@/lib/matching/llmBudget';
import { postingRequirementsFrom } from '@/lib/matching/features';
import { loadMatchProfile, loadVerdicts, rescoreMatchesForJobs } from '@/lib/matching/score';
import { runPool } from '@/lib/ingestion/pool';
import type { RequirementVerdict } from '@/lib/types';
import type { PostingRequirement } from './read-posting';

/**
 * Judge, with Claude, whether a resume meets each of a posting's requirements.
 *
 * Word matching (requirements.ts) decides a requirement by whether its words
 * appear in the resume. That misses equivalents a person sees at once — a
 * "Program Manager, 2019-2024" line meets "program management experience" —
 * and it can be fooled the other way by a word used in a different sense.
 * This asks the model instead, for the jobs that matter most, and stores the
 * answers so the score and the card both use them.
 *
 * The result is per user AND per job: it depends on this person's resume, so
 * unlike the posting read it cannot be shared. It is stored against the
 * active resume's id and goes stale the moment a new resume is uploaded.
 */

// ---------------------------------------------------------------- pure

/**
 * Requirements the model judges. Years asks are left to arithmetic: they are
 * countable, and the resume's per-area years already answer them exactly.
 */
export function judgeableRequirements(requirements: readonly PostingRequirement[]): PostingRequirement[] {
  return requirements.filter((r) => !(r.kind === 'credential' && r.years !== null));
}

function normalizeForQuote(text: string): string {
  return text
    .toLowerCase()
    .replace(/[‘’“”"'`]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * The model's answers, made safe to store.
 *
 * A `met` must carry a quote that is actually in the resume. One that doesn't
 * — a paraphrase, or an invented line — is downgraded to `unknown` rather than
 * trusted, because a false "met" is the error this whole change exists to
 * stop: it is what put a 90 beside "4 of 10 met". Answers for requirements
 * that weren't asked about are dropped; requirements the model skipped simply
 * have no verdict and fall back to word matching.
 */
export function checkedVerdicts(
  asked: readonly PostingRequirement[],
  answers: ReadonlyArray<{ index: number; status: RequirementVerdict['status']; evidence: string | null }>,
  resumeText: string,
): RequirementVerdict[] {
  const haystack = normalizeForQuote(resumeText);
  const seen = new Set<number>();
  const out: RequirementVerdict[] = [];

  for (const a of answers) {
    const req = asked[a.index];
    if (!req || seen.has(a.index)) continue;
    seen.add(a.index);

    const quote = a.evidence?.trim() ? a.evidence.trim().slice(0, 200) : null;
    if (a.status === 'met') {
      const found = quote !== null && normalizeForQuote(quote).length >= 4 && haystack.includes(normalizeForQuote(quote));
      out.push(found ? { label: req.label, status: 'met', evidence: quote } : { label: req.label, status: 'unknown', evidence: null });
    } else {
      out.push({ label: req.label, status: a.status, evidence: null });
    }
  }
  return out;
}

// ---------------------------------------------------------------- the call

const answerSchema = z.object({
  verdicts: z
    .array(
      z.object({
        index: z.number().int(),
        status: z.enum(['met', 'unmet', 'unknown']),
        evidence: z.string().nullable(),
      }),
    ),
  // No .max(): the SDK enforces it only after the reply, so an over-long
  // answer would fail the whole judgment. checkedVerdicts drops extras.
});

const SYSTEM_PROMPT = `You check a resume against a job posting's requirements, one requirement at a time, the
way a careful recruiter would. You judge only what the resume shows. Not potential, not what the person
could learn.

For each numbered requirement, answer:

"met": the resume shows it, directly or through clearly equivalent work. A "Program Manager" role meets
"program management experience". "Led cross-functional teams" meets "cross-functional leadership". Give
"evidence": a short quote copied EXACTLY from the resume, at most 20 words, that shows it. Copy the words
as they appear; do not paraphrase or join separate lines. If you cannot quote it, it is not "met".

"unmet": the kind of experience or domain the resume would plainly show if the person had it, and it
does not. A career in nonprofit program management does not meet "10 years in cybersecurity" or
"cloud-native SaaS environment experience". Adjacent is not equivalent: managing stakeholders is not SaaS
experience. evidence: null.

"unknown": things people often have without listing: specific tools, software, certifications, or a
degree field the resume doesn't state; or when the resume is genuinely ambiguous. evidence: null.

Degrees: a degree requirement names a level and often a subject. If the resume shows a degree in a
DIFFERENT subject than the ones asked for, it is "unmet", unless the posting accepts related fields
or equivalent experience, in which case "unknown". The right level in the wrong subject is not met.

Answer every requirement once, by its number. When unsure between "met" and "unknown", choose "unknown".`;

/**
 * One Claude call judging one posting's requirements against one resume.
 * Null when the LLM is off or the call fails; the caller keeps word matching.
 */
export async function judgeRequirements(
  resumeText: string,
  requirements: readonly PostingRequirement[],
): Promise<RequirementVerdict[] | null> {
  if (!isLlmEnabled()) return null;
  const asked = judgeableRequirements(requirements);
  if (asked.length === 0 || !resumeText.trim()) return null;

  const list = asked.map((r, i) => `${i}. ${r.label}`).join('\n');
  const result = await structured({
    schema: answerSchema,
    model: HAIKU_MODEL,
    system: SYSTEM_PROMPT,
    prompt: `RESUME:\n${resumeText.slice(0, 8000)}\n\nREQUIREMENTS:\n${list}`,
    maxTokens: 1200,
    label: 'judge-requirements',
  });
  if (!result) return null;
  return checkedVerdicts(asked, result.verdicts, resumeText);
}

// ---------------------------------------------------------------- nightly

/** Jobs judged per user per nightly run. Each is one Haiku call. */
export const NIGHTLY_JUDGMENTS_PER_USER = 25;

const JUDGE_CONCURRENCY = 5;

export interface NightlyJudgeResult {
  judged: number;
  rescored: number;
  error: string | null;
}

interface ReadMatchRow {
  job_id: string;
  jobs: { requirements: unknown } | null;
}

/**
 * Judge the requirements of this user's highest-scoring read jobs that have
 * no current verdict, then rescore them.
 *
 * Top of the feed first, for the same reason as the nightly read: the
 * judgment matters most where the user looks, and a job far down the list is
 * not worth a call. A job is judged again only when the resume changes or the
 * posting's requirements were re-read into different wording.
 *
 * Never throws.
 */
export async function judgeTopForUser(
  service: SupabaseClient<Database>,
  userId: string,
  opts: { max?: number; deadline?: number } = {},
): Promise<NightlyJudgeResult> {
  const max = opts.max ?? NIGHTLY_JUDGMENTS_PER_USER;
  const deadline = opts.deadline ?? Number.POSITIVE_INFINITY;

  try {
    // The table arrives by migration, which may land after this code deploys.
    // Check before spending anything: a judgment that can't be stored is a
    // model call paid for and thrown away.
    const probe = await service.from('requirement_verdicts').select('job_id').limit(1);
    if (probe.error) {
      return { judged: 0, rescored: 0, error: `requirement_verdicts unavailable: ${probe.error.message}` };
    }

    const profile = await loadMatchProfile(service, userId);
    const resumeId = profile?.resumeId ?? null;
    if (!profile || !resumeId) return { judged: 0, rescored: 0, error: null };

    // The original text, not the lowercased copy scoring uses, so the quotes
    // shown on the card read the way the user wrote them.
    const { data: resumeRow, error: resumeError } = await service
      .from('resumes')
      .select('raw_text')
      .eq('id', resumeId)
      .maybeSingle();
    if (resumeError) return { judged: 0, rescored: 0, error: `reading resume: ${resumeError.message}` };
    const resumeText = typeof resumeRow?.raw_text === 'string' ? resumeRow.raw_text : '';
    if (!resumeText.trim()) return { judged: 0, rescored: 0, error: null };

    const { data, error } = await service
      .from('job_matches')
      .select('job_id, jobs!inner(requirements)')
      .eq('user_id', userId)
      .not('jobs.synopsis', 'is', null)
      .eq('jobs.is_open', true)
      .order('score', { ascending: false })
      .limit(max * 3);
    if (error) return { judged: 0, rescored: 0, error: `listing read matches: ${error.message}` };

    const rows = (data ?? []) as unknown as ReadMatchRow[];
    const existing = await loadVerdicts(service, userId, resumeId, rows.map((r) => r.job_id));

    // Jobs with something to judge and no current answer for all of it.
    const todo = rows
      .map((r) => ({ jobId: r.job_id, asked: judgeableRequirements(postingRequirementsFrom(r.jobs?.requirements)) }))
      .filter(({ jobId, asked }) => {
        if (asked.length === 0) return false;
        const have = new Set((existing.get(jobId) ?? []).map((v) => v.label));
        return asked.some((r) => !have.has(r.label));
      })
      .slice(0, max);
    if (todo.length === 0 || Date.now() > deadline) return { judged: 0, rescored: 0, error: null };

    const claim = await claimLlmCalls(service, userId, todo.length, REQUIREMENT_JUDGE_DAILY_CALL_CAP);
    if (claim.error) return { judged: 0, rescored: 0, error: `budget claim: ${claim.error}` };
    if (claim.granted === 0) return { judged: 0, rescored: 0, error: null };

    const judgedIds: string[] = [];
    const writeErrors: string[] = [];
    await runPool(
      todo.slice(0, claim.granted),
      JUDGE_CONCURRENCY,
      async ({ jobId, asked }) => {
        const verdicts = await judgeRequirements(resumeText, asked);
        if (!verdicts) return;
        const { error: writeError } = await service.from('requirement_verdicts').upsert(
          {
            user_id: userId,
            job_id: jobId,
            resume_id: resumeId,
            verdicts: verdicts as unknown as Database['public']['Tables']['requirement_verdicts']['Insert']['verdicts'],
            model: HAIKU_MODEL,
            created_at: new Date().toISOString(),
          },
          { onConflict: 'user_id,job_id' },
        );
        if (writeError) {
          writeErrors.push(writeError.message);
          return;
        }
        judgedIds.push(jobId);
      },
      () => Date.now() > deadline,
    );

    const rescored = judgedIds.length > 0 ? await rescoreMatchesForJobs(service, userId, judgedIds) : 0;
    return {
      judged: judgedIds.length,
      rescored,
      error: writeErrors.length > 0 ? `${writeErrors.length} writes failed: ${writeErrors[0]}` : null,
    };
  } catch (err) {
    return { judged: 0, rescored: 0, error: err instanceof Error ? err.message : String(err) };
  }
}
