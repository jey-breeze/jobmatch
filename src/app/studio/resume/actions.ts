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
import { completeText, isLlmEnabled, SONNET_MODEL } from '@/lib/llm';
import { excerptDescription } from '@/lib/documents/brief';

// ─────────────────────────────────────────────────────────────────────────────
// TYPES
// ─────────────────────────────────────────────────────────────────────────────

export type TailorMode = 'polish' | 'rewrite' | 'cover_letter';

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

// ─────────────────────────────────────────────────────────────────────────────
// MAIN ACTION
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Tailors the user's resume (or writes a cover letter) against a specific job.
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
      title:    job.title,
      company:  job.company,
      location: job.location,
      description,
      synopsis: job.synopsis,
    },
    matchScore: match?.score ?? null,
  });

  // ── Call Claude ───────────────────────────────────────────────────────────
  const raw = await completeText({
    model: SONNET_MODEL,
    system,
    prompt,
    maxTokens: 4096,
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
    const kind = mode === 'cover_letter' ? 'cover_letter' : 'resume';
    const { data } = await supabase
      .from('documents')
      .insert({
        user_id: user.id,
        job_id:  jobId,
        kind,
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
// PROMPT BUILDERS
// ─────────────────────────────────────────────────────────────────────────────

function buildSystemPrompt(mode: TailorMode): string {
  const shared = `
You are an expert resume writer following the Stanford GSB resume format and ATS best practices.

STANFORD GSB FORMAT RULES (non-negotiable):
• Single column — never two columns, never tables, never graphics
• Fonts: Calibri or Arial, 11-12pt; minimum 0.70" margins
• Section order: Summary → Experience → Education → Additional
• Each role: bold either the job title OR the company name (choose whichever is more impressive for the audience — not both); dates flush right; employer + location on a separate line below
• 3-4 bullet points per role, maximum 2 lines each
• Bullets start with a strong past-tense action verb (Engineered, Led, Reduced, Grew…), then immediately front-load the most compelling metric or result
• For lesser-known companies, add a single brief parenthetical description after the company name, e.g. "(Series B fintech, 120 employees)"
• No personal pronouns; no "Responsible for"; no soft-skill fluff without evidence
• Target length: two pages maximum

SUMMARY RULES:
• Default: 2-3 sentence prose summary conveying core brand and fit for the role
• Exception: if the candidate's background is genuinely multi-dimensional (e.g. operator + investor, or technical + commercial), use a 2-sentence opener followed by up to 4 tightly written bullet points instead — use this sparingly and only when bullets communicate more clearly than prose

ATS RULES:
• Mirror exact keywords from the job description — do not paraphrase what the posting states
• Use standard section headers only (see above)
• Expand abbreviations the posting may not recognise (AI → Artificial Intelligence where ambiguous)
• [GAP] prefix on any bullet you add that represents a skill gap the candidate is claiming — the user reviews these

SCORING:
• ats_score (0-100): percentage of important posting keywords present in the tailored document
• human_score (0-100): overall readability, narrative coherence, and "interview call" likelihood
• keywords_matched: array of exact terms from the posting that appear in the output
• keywords_missing: important posting terms that could not be matched (candidate lacks them)
• gap_analysis: one sentence per genuine gap between posting requirements and the candidate's background
`.trim();

  if (mode === 'cover_letter') {
    return (
      shared +
      `\n\nYou are writing a COVER LETTER (not a resume). Follow the Stanford GSB two-section structure. Output JSON only — no prose outside the object.`
    );
  }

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
    title:       string;
    company:     string;
    location:    string | null;
    description: string | null;
    synopsis:    string | null;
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
  ]
    .filter(Boolean)
    .join('\n');

  const header = `"header": {
    "name":     "<candidate full name>",
    "email":    "<email address>",
    "phone":    "<phone number if found in resume, else omit>",
    "linkedin": "<LinkedIn URL if found in resume, else omit>",
    "location": "<City, State or City, Country>"
  }`;

  const schema =
    mode === 'cover_letter'
      ? `{
  ${header},
  "why_you_want_me": "<2-sentence opener> followed by up to 4 bullet points highlighting the most relevant skills and sector passion for this specific role",
  "why_i_want_you": "<paragraph demonstrating genuine, specific interest in this company — reference products, culture, recent news, or industry position>",
  "body": "<full cover letter text — begin with candidate name/contact block, then both sections, ready to send>",
  "raw": "<plain text version for .docx export, starting with name/contact block>",
  "ats_score": <0-100>,
  "human_score": <0-100>,
  "keywords_matched": ["<term>", ...],
  "keywords_missing": ["<term>", ...],
  "gap_analysis": ["<one sentence per gap>", ...]
}`
      : `{
  ${header},
  "summary": "<2-3 sentence professional summary; or, if the candidate's background is genuinely multi-dimensional, a 2-sentence opener + up to 4 tightly written bullet points>",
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
      ? 'Lightly edit the resume to better match this job. Preserve the candidate\'s voice and existing structure. Swap in exact keywords from the posting, tighten bullets to start with a strong verb followed immediately by a metric or result, add a brief parenthetical for any lesser-known employer, and keep the total to two pages.'
      : mode === 'rewrite'
        ? 'Fully rewrite the resume in Stanford GSB format, tailored for this specific role. Use 3-4 bullets per role (max 2 lines each), front-load the strongest metric right after the opening verb, add a brief parenthetical for lesser-known employers, and keep the total to two pages. Add [GAP] bullets only for skills the posting explicitly requires that you cannot find evidence of in the resume.'
        : 'Write a cover letter in the Stanford GSB two-section structure. Section 1 — "Why You Want Me": open with 2 sentences on what makes the candidate a strong fit, then 3-4 tight bullet points on the most relevant skills and sector passion. Section 2 — "Why I Want You": one focused paragraph demonstrating specific, researched interest in this company (products, culture, recent news, or industry position). Professional and direct — no filler, no generic opener.'
  }

Return ONLY valid JSON matching this schema (no markdown prose, no explanation outside the object):
\`\`\`json
${schema}
\`\`\`
`.trim();
}
