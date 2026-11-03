'use server';

/**
 * Server Actions for the Resume Studio page.
 *
 * All Claude calls are guarded by isLlmEnabled() and degrade gracefully when
 * ANTHROPIC_API_KEY is absent — the page renders an "AI unavailable" state
 * rather than throwing.
 *
 * Score notes:
 *   The app scores matches 0-100 (see MatchResult in types.ts). The ATS and
 *   human scores returned here use the same range for consistency; the prompt
 *   instructs Claude to stay within 0-100.
 */

import { createClient } from '@/lib/supabase/server';
import type { Json } from '@/lib/db';
import { mergeSignal, readOverrides } from '@/lib/resume/signal-merge';
import { z } from 'zod';
import { isLlmEnabled, structured, SONNET_MODEL } from '@/lib/llm';
import { excerptDescription, requirementsForPrompt } from '@/lib/documents/brief';
import { claimLlmCalls, STUDIO_DAILY_CALL_CAP } from '@/lib/matching/llmBudget';
import {
  tailorResumeForUser,
  type TailorError,
  type TailorExperience,
  type TailorHeader,
  type TailorMode,
  type TailorResult,
} from '@/lib/resume/tailor';

// ─────────────────────────────────────────────────────────────────────────────
// TYPES
// ─────────────────────────────────────────────────────────────────────────────

export type {
  TailorContent,
  TailorError,
  TailorExperience,
  TailorHeader,
  TailorMode,
  TailorResult,
  TailorSkillGroup,
} from '@/lib/resume/tailor';

// ── Cover Letter Builder types ────────────────────────────────────────────────

export type CoverLetterStyle = 'concise' | 'standard' | 'assertive';

export interface CoverLetterVariant {
  style:      CoverLetterStyle;
  styleLabel: string;
  /** Full letter text, ready to send. */
  body:       string;
  wordCount:  number;
}

export interface CoverLetterOutput {
  header:           TailorHeader;
  variants:         CoverLetterVariant[];
  keywords_matched: string[];
  keywords_missing: string[];
}

export interface CoverLetterBuilderResult {
  output:     CoverLetterOutput;
  documentId: string | null;
}

export interface CoverLetterBuilderError {
  error: string;
}

// ── Bullet Refiner types ──────────────────────────────────────────────────────

export type BulletStyle = 'metrics' | 'skills' | 'narrative';

export interface RefineBulletsResult {
  /** One array per role, index-aligned with the experience that was sent in. */
  refined: string[][];
}

export interface RefineBulletsError {
  error: string;
}

// ── Zod schemas for structured output (SDK handles JSON parsing reliably) ─────

const RefinedBulletsSchema = z.object({
  roles: z.array(
    z.object({
      bullets: z.array(z.string()),
    }),
  ),
});

const CoverLetterVariantSchema = z.object({
  style:      z.enum(['concise', 'standard', 'assertive']),
  styleLabel: z.string(),
  body:       z.string(),
  wordCount:  z.number(),
});

const CoverLetterOutputSchema = z.object({
  header: z.object({
    name:     z.string(),
    email:    z.string().optional(),
    phone:    z.string().optional(),
    linkedin: z.string().optional(),
    location: z.string().optional(),
  }),
  variants:         z.array(CoverLetterVariantSchema),
  keywords_matched: z.array(z.string()),
  keywords_missing: z.array(z.string()),
});

// ─────────────────────────────────────────────────────────────────────────────
// SPEND
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Claim one Studio call against today's ceiling. Null when granted, otherwise
 * the message to show. Not exported, so it is not a Server Action.
 *
 * A failed claim (the ceiling could not be consulted) is refused, not waved
 * through: claimLlmCalls is fail-closed on spend, and these are Sonnet calls.
 * The extension's tailor route makes the same choice.
 */
async function claimStudioCall(
  supabase: Awaited<ReturnType<typeof createClient>>,
  userId: string,
): Promise<string | null> {
  const claim = await claimLlmCalls(supabase, userId, 1, STUDIO_DAILY_CALL_CAP);
  if (claim.granted >= 1) return null;
  if (claim.error) {
    console.error(`[studio] LLM claim failed for ${userId}: ${claim.error}`);
    return 'AI features are unavailable right now. Please try again in a moment.';
  }
  return 'You’ve reached today’s limit for AI features. Try again tomorrow.';
}

// ─────────────────────────────────────────────────────────────────────────────
// RESUME TAILOR ACTION
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Tailors the signed-in user's resume against a specific job. The work is in
 * tailorResumeForUser (src/lib/resume/tailor.ts), shared with the browser
 * extension's tailor route; this action only resolves who is asking.
 */
export async function tailorResume(
  jobId: string,
  mode: TailorMode,
): Promise<TailorResult | TailorError> {
  if (!jobId) return { error: 'Job ID is required.' };

  // ── Auth ─────────────────────────────────────────────────────────────────
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: 'You must be signed in to tailor a resume.' };

  // Claimed here rather than inside tailorResumeForUser, because the
  // extension's route already claims before calling it and would pay twice.
  // Checked first so a server with no key doesn't spend a claim on nothing.
  if (!isLlmEnabled()) return { error: 'AI generation is not configured on this server.' };
  const refused = await claimStudioCall(supabase, user.id);
  if (refused) return { error: refused };

  return tailorResumeForUser(supabase, user.id, jobId, mode);
}

// ─────────────────────────────────────────────────────────────────────────────
// COVER LETTER BUILDER ACTION
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Generates three cover letter style variants in a single Claude call.
 *
 * Reuses the same data-fetch pattern as tailorResume. Returns Concise,
 * Standard, and Assertive variants simultaneously so the user can compare
 * and download whichever fits best.
 */
export async function generateCoverLetters(
  jobId: string,
): Promise<CoverLetterBuilderResult | CoverLetterBuilderError> {
  if (!jobId) return { error: 'Job ID is required.' };

  // ── Auth ─────────────────────────────────────────────────────────────────
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: 'You must be signed in to generate cover letters.' };

  // ── LLM guard ────────────────────────────────────────────────────────────
  if (!isLlmEnabled()) {
    return { error: 'AI generation is not configured on this server.' };
  }

  // ── Parallel data fetch ──────────────────────────────────────────────────
  const [jobRow, matchRow, resumeRow, profileRow] = await Promise.all([
    supabase
      .from('jobs')
      .select('title, company, location, remote_mode, description, synopsis, requirements, salary_min, salary_max, salary_currency')
      .eq('id', jobId)
      .maybeSingle(),

    supabase
      .from('job_matches')
      .select('score, signals')
      .eq('user_id', user.id)
      .eq('job_id', jobId)
      .maybeSingle(),

    supabase
      .from('resumes')
      .select('parsed, raw_text')
      .eq('user_id', user.id)
      // The active résumé, the one scoring and the tailor use.
      .eq('is_active', true)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle(),

    supabase
      .from('profiles')
      .select('full_name, email, resume_overrides')
      .eq('id', user.id)
      .maybeSingle(),
  ]);

  if (!jobRow.data) return { error: 'Job not found.' };
  if (!resumeRow.data) {
    return { error: 'No resume found. Upload one in Settings → Resume before generating.' };
  }

  const job     = jobRow.data;
  const match   = matchRow.data;
  const resume  = resumeRow.data;
  const profile = profileRow.data;

  // ── Merge resume signal ───────────────────────────────────────────────────
  const parsed    = resume.parsed as Parameters<typeof mergeSignal>[0];
  const overrides = readOverrides(profile?.resume_overrides ?? null);
  const signal    = mergeSignal(parsed, overrides);

  // ── Build prompt ──────────────────────────────────────────────────────────
  const description = excerptDescription(job.description);
  const rawText     = typeof resume.raw_text === 'string' ? resume.raw_text.slice(0, 6000) : '';

  const system = buildCoverLetterSystemPrompt();
  const prompt = buildCoverLetterUserPrompt({
    candidateName:  profile?.full_name ?? null,
    candidateEmail: profile?.email     ?? null,
    signal,
    rawText,
    job: {
      title:        job.title,
      company:      job.company,
      location:     job.location,
      description,
      synopsis:     job.synopsis,
      requirements: requirementsForPrompt(job.requirements),
    },
    matchScore: match?.score ?? null,
  });

  // ── Spend ────────────────────────────────────────────────────────────────
  // After the lookups, so a missing job or résumé doesn't cost a claim.
  const refused = await claimStudioCall(supabase, user.id);
  if (refused) return { error: refused };

  // ── Call Claude ───────────────────────────────────────────────────────────
  // Three variants × ~300 words each, plus JSON overhead → ~5000 tokens is safe.
  // Use structured() so the SDK handles JSON extraction — avoids parse failures
  // caused by unescaped newlines or quotes in multi-paragraph letter bodies.
  const result = await structured({
    schema:    CoverLetterOutputSchema,
    model:     SONNET_MODEL,
    system,
    prompt,
    maxTokens: 5000,
    label:     'cover-letter-builder',
  });

  if (!result) {
    return { error: 'Cover letter generation failed. Please try again.' };
  }

  const output: CoverLetterOutput = {
    ...result,
    keywords_matched: result.keywords_matched ?? [],
    keywords_missing: result.keywords_missing ?? [],
    variants:         result.variants         ?? [],
  };

  // ── Persist to documents (best-effort) ────────────────────────────────────
  let documentId: string | null = null;
  try {
    const { data } = await supabase
      .from('documents')
      .insert({
        user_id: user.id,
        job_id:  jobId,
        kind:    'cover_letter',
        status:  'draft',
        title:   `${job.title} at ${job.company}`,
        // Read back by the Cover Letter Builder page (saved-letters.ts).
        content: output as unknown as Json,
      })
      .select('id')
      .single();
    documentId = data?.id ?? null;
  } catch (err) {
    console.error('[generateCoverLetters] document save failed', err);
  }

  return { output, documentId };
}

// ─────────────────────────────────────────────────────────────────────────────
// BULLET REFINER ACTION
// ─────────────────────────────────────────────────────────────────────────────

const MAX_ROLES            = 12;
const MAX_BULLETS_PER_ROLE = 8;
const MAX_BULLET_CHARS     = 600;

/**
 * Rewrites every bullet of an already-tailored resume in one chosen style.
 *
 * One Claude call covers all roles, so the user reviews everything in a single
 * pass instead of prompting bullet by bullet. The source resume is re-read
 * server-side so the model can check facts against it; bullets from the client
 * are only the text to transform, never the source of truth for metrics.
 *
 * The result is index-aligned with the input. If the model drops or adds a
 * bullet, the original is kept in that slot so the review UI never shifts.
 */
export async function refineBullets(
  jobId: string,
  style: BulletStyle,
  experience: TailorExperience[],
): Promise<RefineBulletsResult | RefineBulletsError> {
  if (!jobId) return { error: 'Job ID is required.' };
  if (!['metrics', 'skills', 'narrative'].includes(style)) {
    return { error: 'Unknown bullet style.' };
  }
  if (!Array.isArray(experience) || experience.length === 0) {
    return { error: 'There are no bullets to refine. Tailor your resume first.' };
  }

  // ── Auth ─────────────────────────────────────────────────────────────────
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: 'You must be signed in to refine bullets.' };

  // ── LLM guard ────────────────────────────────────────────────────────────
  if (!isLlmEnabled()) {
    return { error: 'AI refinement is not configured on this server.' };
  }

  // ── Sanitise client input ────────────────────────────────────────────────
  const roles = experience.slice(0, MAX_ROLES).map((role) => ({
    role:    String(role.role ?? '').slice(0, 200),
    org:     String(role.org ?? '').slice(0, 200),
    bullets: (Array.isArray(role.bullets) ? role.bullets : [])
      .slice(0, MAX_BULLETS_PER_ROLE)
      .map((b) => String(b).slice(0, MAX_BULLET_CHARS)),
  }));

  // ── Data fetch ───────────────────────────────────────────────────────────
  const [jobRow, resumeRow] = await Promise.all([
    supabase
      .from('jobs')
      .select('title, company, description, requirements')
      .eq('id', jobId)
      .maybeSingle(),

    supabase
      .from('resumes')
      .select('raw_text')
      .eq('user_id', user.id)
      // The active résumé, the one scoring and the tailor use.
      .eq('is_active', true)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);

  if (!jobRow.data) return { error: 'Job not found.' };

  const job     = jobRow.data;
  const rawText = typeof resumeRow.data?.raw_text === 'string'
    ? resumeRow.data.raw_text.slice(0, 6000)
    : '';

  const prompt = buildRefineUserPrompt({
    style,
    roles,
    rawText,
    job: {
      title:        job.title,
      company:      job.company,
      description:  excerptDescription(job.description),
      requirements: requirementsForPrompt(job.requirements),
    },
  });

  // ── Spend ────────────────────────────────────────────────────────────────
  const refused = await claimStudioCall(supabase, user.id);
  if (refused) return { error: refused };

  // ── Call Claude ───────────────────────────────────────────────────────────
  const result = await structured({
    schema:    RefinedBulletsSchema,
    model:     SONNET_MODEL,
    system:    buildRefineSystemPrompt(style),
    prompt,
    maxTokens: 4000,
    label:     'bullet-refiner',
  });

  if (!result) {
    return { error: 'Bullet refinement failed. Please try again.' };
  }

  // ── Align output to input (never let a missing bullet shift the review) ──
  const refined = roles.map((role, i) =>
    role.bullets.map((original, j) => {
      const rewrite = result.roles[i]?.bullets[j];
      // [GAP] bullets are flags for the user, not content to polish.
      if (original.trimStart().startsWith('[GAP]')) return original;
      return typeof rewrite === 'string' && rewrite.trim() ? rewrite.trim() : original;
    }),
  );

  return { refined };
}

// ─────────────────────────────────────────────────────────────────────────────
// PROMPT BUILDERS — COVER LETTER
// ─────────────────────────────────────────────────────────────────────────────

function buildCoverLetterSystemPrompt(): string {
  return `
You are an expert cover letter writer. You produce three distinct cover letter variants in a single response.

WHAT HIRING MANAGERS ACTUALLY EVALUATE (in order of weight):
1. Relevant experience — how directly the candidate's background maps to the role's real needs
2. Personality and voice — whether this reads as a specific person, not a template
3. Company knowledge — evidence that the candidate understands what this organization does and why this role exists
4. Job description understanding — genuine engagement with the posting, not keyword matching alone
5. Motivation — why this company specifically, not just any company hiring for this title

CORE RULES — ALL THREE VARIANTS:
• Open with the company or role, not the candidate's credentials. The first sentence must express specific, genuine enthusiasm for this role at this company — grounded in something real from the job description or synopsis — then connect to the candidate's strongest relevant qualification. Never open with "I am writing to apply for" or any variant of it.
• Include one sentence per variant that demonstrates genuine knowledge of the company or role specifically. Draw from the job description, synopsis, or company name — make it feel like the candidate did more than read the title.
• Connect the company's implied challenge (read from the job description) to the candidate's specific proof point. This is the structural core: their stated need → your concrete answer.
• No superlatives. Do not use: exceptional, outstanding, superb, passionate, dedicated, dynamic, seasoned, results-driven, or similar. Specific and moderate language is more credible than confident-but-generic language.
• Use only verifiable facts from the resume — never fabricate or estimate metrics.
• Sound like a specific person wrote this — vary sentence length and structure; avoid parallel lists; use natural transitions.
• Mirror exact keyword phrases from the posting — not synonyms, not paraphrases.
• Submission-ready — no placeholders, no brackets, no [ESTIMATE] tags.
• Address "Dear Hiring Team," unless the posting names the hiring manager.
• End every variant with a concrete, confident call-to-action sentence.
• Include the candidate's contact block at the top (name on one line, then email · phone · location on the line below).

THE THREE VARIANTS:

concise (150–200 words) — Problem-Solution.
No pleasantries. No warm-up. Structure: open with a single sentence that names the company's challenge or need from the posting → connect the candidate's strongest proof point as the direct answer → one "why this company" sentence → confident CTA. Every sentence carries information. Cut anything that restates what another sentence already said. Tone: executive, tight.

standard (290–330 words) — Full Narrative.
The complete, balanced version. Structure: company-specific opener (genuine enthusiasm grounded in the posting) → body paragraph connecting the company's need to the candidate's experience with at least one concrete proof point → a short "why this company" paragraph showing real knowledge of the organization → closing CTA. Warm but not gushing. Professional but not sterile. This is the version most candidates would submit.

assertive (240–270 words) — Company Need First.
Open with the company's stated challenge or need pulled directly from the job description — not the candidate's credentials. Immediately present the candidate as the specific answer with the single strongest proof point from the resume. Reinforce with one additional relevant credential. Close directly. No hedging, no pleasantries, no warm-up paragraph. Bold without being arrogant — the distinction is specificity, not volume. Tone: direct, confident.
`.trim();
}

function buildCoverLetterUserPrompt(args: {
  candidateName:  string | null;
  candidateEmail: string | null;
  signal:         ReturnType<typeof mergeSignal>;
  rawText:        string;
  job: {
    title:        string;
    company:      string;
    location:     string | null;
    description:  string | null;
    synopsis:     string | null;
    requirements: string | null;
  };
  matchScore: number | null;
}): string {
  const { candidateName, candidateEmail, signal, rawText, job, matchScore } = args;

  const profileSummary = [
    candidateName  ? `Candidate name:  ${candidateName}`  : null,
    candidateEmail ? `Candidate email: ${candidateEmail}` : null,
    signal.titles.length            ? `Recent titles: ${signal.titles.slice(0, 3).join(', ')}` : null,
    signal.years_experience != null ? `Years of experience: ${signal.years_experience}` : null,
    signal.seniority                ? `Seniority: ${signal.seniority}` : null,
    signal.location                 ? `Location: ${signal.location}` : null,
    signal.skills.length            ? `Skills: ${signal.skills.slice(0, 15).join(', ')}` : null,
    signal.industries.length        ? `Industries: ${signal.industries.slice(0, 5).join(', ')}` : null,
  ]
    .filter(Boolean)
    .join('\n');

  const scoreNote = matchScore != null ? `\nCurrent match score: ${matchScore}/100` : '';

  const jobSection = [
    `JOB: ${job.title} at ${job.company}${job.location ? ` (${job.location})` : ''}`,
    job.synopsis ? `Synopsis: ${job.synopsis}` : null,
    job.description ? `\nJob Description:\n${job.description}` : null,
    job.requirements ? `\nKey Requirements (mirror these verbatim):\n${job.requirements}` : null,
  ]
    .filter(Boolean)
    .join('\n');

  const contactNote = candidateName
    ? `NOTE — header: name is "${candidateName}", email is "${candidateEmail ?? 'scan raw text'}". Scan the raw resume text for phone number and LinkedIn URL (linkedin.com/in/...) and include in the header object. If not found leave those keys out.`
    : `NOTE — header: scan the raw resume text for the candidate's name, email, phone number, and LinkedIn URL and include whatever is present.`;

  return `
CANDIDATE PROFILE:
${profileSummary}${scoreNote}

CANDIDATE RESUME (raw text):
${rawText || '(No resume text available — use the profile above.)'}

${jobSection}

TASK: Write three cover letter variants (concise, standard, assertive) for the role above. Each variant must be complete and submission-ready.

${contactNote}

For header: name, email, phone (if found in raw text), linkedin URL (linkedin.com/in/... if found), location.
For each variant: style key (concise/standard/assertive), styleLabel (Concise/Standard/Assertive), body (full letter text), wordCount (integer).
For keywords_matched and keywords_missing: terms from the job posting relative to the candidate's resume.
`.trim();
}

// ─────────────────────────────────────────────────────────────────────────────
// PROMPT BUILDERS — BULLET REFINER
// ─────────────────────────────────────────────────────────────────────────────

const BULLET_STYLE_RULES: Record<BulletStyle, string> = {
  metrics: `METRICS STYLE — lead with the outcome.
Put the number, percentage, scale, or measurable result in the first half of the bullet, then say how it was achieved.
Pattern: [result or scale] + [by / through] + [what the candidate did].
Only use figures that appear in the bullet itself or in the source resume. If no real figure exists, lead with the concrete scope instead (team size, number of programs, budget owner, frequency) using only facts that are present. Never invent, round up, or estimate a number.`,

  skills: `SKILLS STYLE — lead with the capability.
Open with a strong past-tense verb followed by the tool, method, or competency the job posting asks for, then the result.
Pattern: [verb] + [skill / tool / method from the posting] + [to do what] + [result].
Mirror exact keyword phrases from the job posting where the candidate's real work supports them. This version is tuned for ATS keyword matching.`,

  narrative: `NARRATIVE STYLE — lead with the situation and the change.
Show what the candidate walked into and what was different because of them. It should read like a person describing their own work, not a template.
Pattern: [what was built, fixed, or changed] + [the context that made it matter] + [the result].
Vary sentence rhythm across bullets. Avoid starting consecutive bullets with the same verb. Best for leadership, mission-driven, and senior roles.`,
};

function buildRefineSystemPrompt(style: BulletStyle): string {
  return `
You rewrite resume bullets for a job-matching app. You receive bullets that were already tailored to a job and rewrite every one of them in a single chosen style.

${BULLET_STYLE_RULES[style]}

RULES FOR EVERY BULLET:
• Stay faithful to what the candidate actually did. You are changing emphasis and wording, not the facts.
• Metrics must come from the bullet or the source resume only. Never fabricate, estimate, or add placeholder brackets.
• One sentence, maximum two printed lines (about 30 words).
• Start with a strong past-tense verb (present tense only for a current role that already uses it). Never "Responsible for", never personal pronouns.
• No superlatives: exceptional, outstanding, passionate, dynamic, results-driven, seasoned.
• If a bullet begins with [GAP], return it exactly unchanged.

OUTPUT SHAPE:
Return the same number of roles in the same order, and the same number of bullets per role in the same order. Bullet N of your output replaces bullet N of the input.
`.trim();
}

function buildRefineUserPrompt(args: {
  style:   BulletStyle;
  roles:   Array<{ role: string; org: string; bullets: string[] }>;
  rawText: string;
  job: {
    title:        string;
    company:      string;
    description:  string | null;
    requirements: string | null;
  };
}): string {
  const { style, roles, rawText, job } = args;

  const jobSection = [
    `JOB: ${job.title} at ${job.company}`,
    job.description  ? `\nJob Description:\n${job.description}` : null,
    job.requirements ? `\nKey Requirements (mirror these verbatim where honest):\n${job.requirements}` : null,
  ]
    .filter(Boolean)
    .join('\n');

  const bulletsSection = roles
    .map((r, i) => {
      const lines = r.bullets.map((b, j) => `  ${j + 1}. ${b}`).join('\n');
      return `ROLE ${i + 1}: ${r.role}${r.org ? ` — ${r.org}` : ''}\n${lines || '  (no bullets)'}`;
    })
    .join('\n\n');

  return `
SOURCE RESUME (raw text — the only valid source for facts and metrics):
${rawText || '(No source text available — work only from the bullets below and add no new facts.)'}

${jobSection}

BULLETS TO REWRITE (${style} style):
${bulletsSection}

TASK: Rewrite every bullet above in the ${style} style. Return roles in the same order with the same bullet count per role.
`.trim();
}
