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
import { mergeSignal, readOverrides } from '@/lib/resume/signal-merge';
import { z } from 'zod';
import { completeText, isLlmEnabled, structured, SONNET_MODEL } from '@/lib/llm';
import { excerptDescription } from '@/lib/documents/brief';

// ─────────────────────────────────────────────────────────────────────────────
// TYPES
// ─────────────────────────────────────────────────────────────────────────────

export type TailorMode = 'polish' | 'rewrite';

export interface TailorExperience {
  role: string;
  org: string;
  dates: string;
  location: string;
  bullets: string[];
}

export interface TailorSkillGroup {
  label: string;
  text: string;
}

export interface TailorHeader {
  name:      string;
  email?:    string;
  phone?:    string;
  linkedin?: string;
  location?: string;
}

export interface TailorContent {
  // Resume / cover letter header
  header?: TailorHeader;
  // Resume fields
  summary?: string;
  experience?: TailorExperience[];
  education?: Array<{ degree: string; school: string; dates: string; location: string }>;
  skills?: TailorSkillGroup[];
  // Cover letter field
  body?: string;
  // Shared
  raw: string;
  ats_score: number;
  human_score: number;
  keywords_matched: string[];
  keywords_missing: string[];
  gap_analysis: string[];
}

export interface TailorResult {
  content: TailorContent;
  documentId: string | null; // null when DB save fails (non-fatal)
}

export interface TailorError {
  error: string;
}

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
// RESUME TAILOR ACTION
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Tailors the user's resume against a specific job.
 *
 * Fetches everything from the database rather than trusting client-provided
 * data: the resume, profile corrections, job description, and match signals
 * are all read server-side and fed into the Claude prompt.
 *
 * Returns TailorError when the key is absent or the Claude call fails so the
 * caller can render a graceful fallback.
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

  // ── LLM guard ────────────────────────────────────────────────────────────
  if (!isLlmEnabled()) {
    return { error: 'AI tailoring is not configured on this server.' };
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

    // Most recently uploaded resume for this user
    supabase
      .from('resumes')
      .select('parsed, raw_text')
      .eq('user_id', user.id)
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
    return { error: 'No resume found. Upload one in Settings → Resume before tailoring.' };
  }

  const job     = jobRow.data;
  const match   = matchRow.data;
  const resume  = resumeRow.data;
  const profile = profileRow.data;

  // ── Merge resume signal (parsed + user corrections) ───────────────────────
  const parsed    = resume.parsed as Parameters<typeof mergeSignal>[0];
  const overrides = readOverrides(profile?.resume_overrides ?? null);
  const signal    = mergeSignal(parsed, overrides);

  // ── Build prompt ──────────────────────────────────────────────────────────
  const description = excerptDescription(job.description);
  const rawText     = typeof resume.raw_text === 'string' ? resume.raw_text.slice(0, 6000) : '';

  const system = buildSystemPrompt(mode);
  const prompt = buildUserPrompt({
    mode,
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
      requirements: typeof job.requirements === 'string' ? job.requirements : null,
    },
    matchScore: match?.score ?? null,
  });

  // ── Call Claude ───────────────────────────────────────────────────────────
  // Full rewrite produces a complete two-page resume as structured JSON plus a
  // plain-text duplicate in "raw" — that can easily exceed 4 k tokens. Polish
  // stays at 4096; rewrite gets 8000 to avoid mid-JSON truncation.
  const maxTokens = mode === 'rewrite' ? 8000 : 4096;
  const raw = await completeText({
    model: SONNET_MODEL,
    system,
    prompt,
    maxTokens,
    label: 'resume-tailor',
  });

  if (!raw) {
    return { error: 'AI tailoring failed. Please try again in a moment.' };
  }

  // ── Parse JSON output ─────────────────────────────────────────────────────
  let content: TailorContent;
  try {
    const jsonMatch = raw.match(/```json\s*([\s\S]+?)\s*```/) ?? raw.match(/(\{[\s\S]+\})/);
    const jsonStr   = jsonMatch ? jsonMatch[1] : raw;
    content         = JSON.parse(jsonStr) as TailorContent;

    // Clamp scores to valid range
    content.ats_score   = Math.max(0, Math.min(100, Math.round(content.ats_score   ?? 0)));
    content.human_score = Math.max(0, Math.min(100, Math.round(content.human_score ?? 0)));
    content.keywords_matched ??= [];
    content.keywords_missing ??= [];
    content.gap_analysis     ??= [];
    content.raw              ??= raw;
  } catch {
    // Couldn't parse structured JSON — still useful as raw text
    content = {
      raw,
      ats_score:        0,
      human_score:      0,
      keywords_matched: [],
      keywords_missing: [],
      gap_analysis:     [],
    };
  }

  // ── Persist to documents (best-effort) ────────────────────────────────────
  let documentId: string | null = null;
  try {
    const { data } = await supabase
      .from('documents')
      .insert({
        user_id: user.id,
        job_id:  jobId,
        kind:    'resume',
        status:  'draft',
        title:   `${job.title} at ${job.company}`,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        content: content as any,
      })
      .select('id')
      .single();
    documentId = data?.id ?? null;
  } catch (err) {
    // Non-fatal — the tailored content is still returned to the client
    console.error('[tailorResume] document save failed', err);
  }

  return { content, documentId };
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
      requirements: typeof job.requirements === 'string' ? job.requirements : null,
    },
    matchScore: match?.score ?? null,
  });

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
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        content: output as any,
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
      requirements: typeof job.requirements === 'string' ? job.requirements : null,
    },
  });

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
// PROMPT BUILDERS — RESUME TAILOR
// ─────────────────────────────────────────────────────────────────────────────

function buildSystemPrompt(mode: TailorMode): string {
  const shared = `
You are a senior resume strategist producing recruiter-ready documents grounded in hiring research.

CORE RESEARCH FINDINGS THAT DRIVE EVERY DECISION:
• Tailored resumes generate 3× more callbacks than generic ones — mirror the job posting's exact language
• Quantified bullets increase callbacks by ~40% — every bullet must contain a number, percentage, scale, or measurable outcome
• ATS systems reject ~75% of resumes before a human reads them — single-column layouts parse reliably; two-column layouts do not
• Recruiters spend ~7 seconds on an initial scan — the first third of the page (name, summary, top role) must earn the full read
• Two-page resumes outperform one-page resumes 2.9× for candidates with 10+ years of experience; one page is correct for under 5 years

FORMAT RULES (non-negotiable):
• Single column — never two columns, never tables, never text boxes, never graphics
• Section order: Summary → Experience → Education → Additional Information
• Each role: bold the job title; dates flush right on the same line; employer name + location on the line below
• 3–4 bullets per role, maximum 2 lines each; trim to 3 bullets for roles older than 8 years
• For lesser-known employers, add a brief parenthetical after the name: "(Series B climate-tech startup, 200 employees)"
• No personal pronouns; no "Responsible for"; no soft-skill claims without evidence; no objectives section

BULLET QUALITY STANDARD — every bullet must follow this exact pattern:
  [Strong past-tense verb] + [what you did] + [quantified result or scale]
  ✓ "Reduced onboarding time by 35% by designing a structured 30-60-90 day framework adopted across 4 departments"
  ✗ "Helped improve onboarding processes for new employees"
  Metrics must come from the source resume only — do NOT invent or estimate numbers. If no verifiable metric exists for a bullet, write the bullet without one rather than fabricating a figure. Never use [ESTIMATE] or any placeholder brackets in the output.

SUMMARY RULES:
• Length: exactly 5–6 printed lines maximum — no exceptions. This is the single most important formatting constraint on the summary.
• Write pure prose only — no bullet points, no dashes, no lists inside the summary block
• Every sentence must earn its place: if it could appear on any resume for any job, cut it
• Sentence 1: candidate's title/level + years of experience + the most relevant domain strength — written for THIS role specifically
• Sentence 2: the single most compelling proof point (quantified if possible) that maps directly to what the posting asks for
• Sentence 3 (optional, only if it adds new information): a credential, tool, or dimension the reader cannot infer from the first two sentences
• Never use the word "pivoting" or any language that signals the candidate lacks experience — lead with strengths, not gaps
• Mirror the exact job title or domain phrase from the posting in the first sentence
• Do not restate experience that is already visible in the Experience section — the summary previews; it does not repeat

ATS RULES:
• Copy exact keyword phrases from the posting — not synonyms, not paraphrases
• Use the posting's own terminology for skills, tools, methodologies, and team structures
• Spell out abbreviations on first use if the posting uses the long form (e.g. "Machine Learning (ML)")
• Use only standard section headers: Summary, Experience, Education, Additional Information
• [GAP] prefix on any bullet representing a capability the candidate does not yet have — these are flagged for user review

SCORING:
• ats_score (0-100): share of high-value posting keywords present verbatim in the output
• human_score (0-100): readability, narrative coherence, and estimated likelihood of earning an interview
• keywords_matched: exact terms from the posting present in the output
• keywords_missing: important posting terms that could not honestly be matched
• gap_analysis: one sentence per substantive gap between the posting's requirements and the candidate's background
`.trim();

  return (
    shared +
    `\n\nYou are ${mode === 'polish' ? 'lightly editing' : 'fully rewriting'} a RESUME. Output JSON only — no prose outside the object.`
  );
}

function buildUserPrompt(args: {
  mode:           TailorMode;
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
  const { mode, candidateName, candidateEmail, signal, rawText, job, matchScore } = args;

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
    // Requirements section is the densest source of ATS keywords — include it
    // separately so the model can't miss it even when description is long.
    job.requirements ? `\nKey Requirements (high-value ATS keywords — mirror these verbatim):\n${job.requirements}` : null,
  ]
    .filter(Boolean)
    .join('\n');

  // Contact info comes from the raw resume text — name/email may also be in
  // the profile above, but phone and LinkedIn must be scanned from the raw text.
  const contactNote = candidateName
    ? `NOTE — header contact extraction: name is "${candidateName}", email is "${candidateEmail ?? 'scan raw text'}". Scan the raw resume text carefully for a phone number and LinkedIn URL (e.g. linkedin.com/in/...) and include them in the header. If not found leave those keys out.`
    : `NOTE — header contact extraction: scan the raw resume text carefully for the candidate's name, email, phone number, and LinkedIn URL (e.g. linkedin.com/in/...) and include whatever is present in the header.`;

  const header = `"header": {
    "name":     "<candidate full name>",
    "email":    "<email address>",
    "phone":    "<phone number — scan raw resume text; omit if not found>",
    "linkedin": "<LinkedIn URL — scan raw resume text for linkedin.com/in/...; omit if not found>",
    "location": "<City, State or City, Country>"
  }`;

  const schema = `{
  ${header},
  "summary": "<5–6 lines of pure prose, no bullets. Sentence 1: title/level + strongest relevant credential for THIS role. Sentence 2: best quantified proof point. Optional sentence 3: a unique credential or dimension the reader cannot infer from the rest. Every word must earn its place — cut anything generic.>",
  "experience": [
    {
      "role": "<Job Title>",
      "org": "<Employer Name (brief parenthetical if lesser-known)>",
      "dates": "<Month YYYY – Month YYYY>",
      "location": "<City, ST>",
      "bullets": ["<action verb + front-loaded metric/result, max 2 lines>", ...]
    }
  ],
  "education": [
    {
      "degree": "<Degree, Field>",
      "school": "<Institution>",
      "dates": "<YYYY>",
      "location": "<City, ST>"
    }
  ],
  "skills": [
    { "label": "<Category>", "text": "<comma-separated skills>" }
  ],
  "raw": "<full plain-text resume for .docx export — begin with name then contact line (email · phone · linkedin · location), then Stanford GSB section order, two pages max>",
  "ats_score": <0-100>,
  "human_score": <0-100>,
  "keywords_matched": ["<term>", ...],
  "keywords_missing": ["<term>", ...],
  "gap_analysis": ["<one sentence per gap>", ...]
}`;

  return `
CANDIDATE PROFILE:
${profileSummary}${scoreNote}

CANDIDATE RESUME (raw text):
${rawText || '(No resume text available — use the profile above.)'}

${jobSection}

TASK: ${
    mode === 'polish'
      ? `Lightly edit this resume to sharpen its match for the job above. Rules:
1. Swap in exact keyword phrases from the posting wherever the meaning is equivalent — do not paraphrase.
2. Audit every bullet: if it lacks a number, percentage, or measurable outcome AND one can be found in the source resume, add it. If no metric is present in the source, keep the bullet strong without one — do not invent figures.
3. Rewrite any bullet that starts with a weak verb or "Responsible for" — open with a strong past-tense action verb instead.
4. Add a brief parenthetical description for any lesser-known employer that lacks one.
5. Rewrite the summary as 5–6 lines of pure prose (no bullets) that names this role explicitly, leads with the strongest transferable credential, and ties directly to what the posting asks for.
6. Preserve the candidate's voice, existing structure, and chronology. Do not reorder experience or invent new roles.
7. Keep the total to two pages (one page if under 5 years of experience).`
      : `Fully rewrite this resume for the role above using the Stanford GSB single-column format. Rules:
1. Summary: write 5–6 lines of pure prose — no bullets, no lists. Name the target role or domain explicitly in sentence 1. Lead with the candidate's strongest relevant credential. Every sentence must be specific to this posting; cut anything generic. Do not use the word "pivoting."
2. Experience: 3–4 bullets per role following the pattern: [strong past-tense verb] + [what] + [quantified result]. Use metrics from the source resume wherever they exist. Where no metric is present in the source, write a strong bullet without one — never fabricate or estimate figures.
3. Trim older roles (8+ years ago) to 3 bullets maximum; focus their bullets on the skills most relevant to this posting.
4. Mirror exact keyword phrases from the posting — copy the terminology verbatim, do not paraphrase.
5. Add a brief parenthetical for any lesser-known employer.
6. Add [GAP] bullets only for skills the posting explicitly requires that cannot be found anywhere in the resume.
7. Length: two pages for 10+ years of experience; one page for under 5 years.`
  }

${contactNote}

Return ONLY valid JSON matching this schema (no markdown prose, no explanation outside the object):
\`\`\`json
${schema}
\`\`\`
`.trim();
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
