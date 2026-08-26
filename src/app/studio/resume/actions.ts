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
import { renderDocx } from '@/lib/documents/render-docx';
import { renderPdf } from '@/lib/documents/render-pdf';
import type { DocMeta, RenderableContent } from '@/lib/documents/render-shared';
import type { PostingRequirement } from '@/lib/jobs/read-posting';
import type { FeatureName } from '@/lib/types';
import type { Json } from '@/lib/db';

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

export interface TailorContent {
  // Resume fields
  summary?: string;
  experience?: TailorExperience[];
  education?: Array<{ degree: string; school: string; dates: string; location: string }>;
  skills?: TailorSkillGroup[];
  // Cover letter field
  body?: string;
  // Fallback plain text, only used when structured parsing fails
  raw?: string;
  // Shared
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

export type DocFormat = 'pdf' | 'docx';

// Only the dimensions a résumé rewrite can actually move. Location, salary,
// remote, company-size and recency are outside the candidate's control, so
// they never belong in a "focus your tailoring here" hint.
const TAILORABLE_FEATURE_LABELS: Partial<Record<FeatureName, string>> = {
  title_match: 'title alignment',
  skills_match: 'skills coverage',
  experience_match: 'relevant experience',
  seniority_match: 'seniority',
  industry_match: 'industry fit',
  education_match: 'education',
};

// ─────────────────────────────────────────────────────────────────────────────
// MAIN ACTION
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Tailors the user's resume (or writes a cover letter) against a specific job.
 *
 * Fetches everything from the database rather than trusting client-provided
 * data: the resume, profile corrections, job description, match signals and
 * structured requirements are all read server-side and fed into the prompt.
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
      .select(
        'title, company, location, remote_mode, description, synopsis, requirements, seniority_level, years_experience_min, salary_min, salary_max, salary_currency',
      )
      .eq('id', jobId)
      .maybeSingle(),

    supabase
      .from('job_matches')
      .select('score, signals')
      .eq('user_id', user.id)
      .eq('job_id', jobId)
      .maybeSingle(),

    // The active résumé, matching how the feed and scorer pick it.
    supabase
      .from('resumes')
      .select('parsed, raw_text, parse_status')
      .eq('user_id', user.id)
      .eq('is_active', true)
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
  if (resumeRow.data.parse_status !== 'parsed' || !resumeRow.data.parsed) {
    return {
      error:
        resumeRow.data.parse_status === 'pending'
          ? 'Your resume is still being read. Try again in a moment.'
          : 'We could not read your resume. Re-upload it in Settings → Resume.',
    };
  }

  const job = jobRow.data;
  const match = matchRow.data;
  const resume = resumeRow.data;
  const profile = profileRow.data;

  // ── Merge resume signal (parsed + user corrections) ───────────────────────
  const parsed = resume.parsed as Parameters<typeof mergeSignal>[0];
  const overrides = readOverrides(profile?.resume_overrides ?? null);
  const signal = mergeSignal(parsed, overrides);

  // ── Focus areas from the match signals (weakest tailorable dimensions) ────
  const features = ((match?.signals as { features?: Record<string, number> } | null)?.features ??
    {}) as Partial<Record<FeatureName, number>>;
  const focusAreas = (Object.keys(TAILORABLE_FEATURE_LABELS) as FeatureName[])
    .map((name) => ({ name, value: features[name] }))
    .filter((f): f is { name: FeatureName; value: number } => typeof f.value === 'number')
    .filter((f) => f.value < 0.6)
    .sort((a, b) => a.value - b.value)
    .slice(0, 4)
    .map((f) => `${TAILORABLE_FEATURE_LABELS[f.name]} (${Math.round(f.value * 100)}%)`);

  const requirements = ((job.requirements as unknown as PostingRequirement[]) ?? []).slice(0, 12);

  // ── Build prompt ──────────────────────────────────────────────────────────
  const description = excerptDescription(job.description);
  const rawText = typeof resume.raw_text === 'string' ? resume.raw_text.slice(0, 6000) : '';

  const system = buildSystemPrompt(mode);
  const prompt = buildUserPrompt({
    mode,
    candidateName: profile?.full_name ?? null,
    signal,
    rawText,
    job: {
      title: job.title,
      company: job.company,
      location: job.location,
      description,
      synopsis: job.synopsis,
    },
    matchScore: match?.score ?? null,
    focusAreas,
    requirements,
  });

  // ── Call Claude ───────────────────────────────────────────────────────────
  const raw = await completeText({
    model: SONNET_MODEL,
    system,
    prompt,
    // A full résumé as structured JSON (summary + several roles × bullets +
    // education + skills) overruns 4096 and truncates mid-object, which then
    // fails to parse. Give it room to close the object.
    maxTokens: 8192,
    label: 'resume-tailor',
  });

  if (!raw) {
    return { error: 'AI tailoring failed. Please try again in a moment.' };
  }

  // ── Parse JSON output ─────────────────────────────────────────────────────
  let content: TailorContent;
  try {
    content = JSON.parse(extractJsonObject(raw)) as TailorContent;

    // Clamp scores to valid range
    content.ats_score = Math.max(0, Math.min(100, Math.round(content.ats_score ?? 0)));
    content.human_score = Math.max(0, Math.min(100, Math.round(content.human_score ?? 0)));
    content.keywords_matched ??= [];
    content.keywords_missing ??= [];
    content.gap_analysis ??= [];
  } catch {
    // Couldn't parse structured JSON — still useful as raw text
    content = {
      raw,
      ats_score: 0,
      human_score: 0,
      keywords_matched: [],
      keywords_missing: [],
      gap_analysis: [],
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
        job_id: jobId,
        kind,
        status: 'draft',
        title: `${job.title} at ${job.company}`,
        content: content as unknown as Json,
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
// DOWNLOAD ACTION — render tailored content to PDF or Word, server-side
// ─────────────────────────────────────────────────────────────────────────────

export interface RenderedDoc {
  base64: string;
  filename: string;
  mime: string;
}

const MIME: Record<DocFormat, string> = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
};

/**
 * Renders already-tailored content into a downloadable PDF or Word file.
 *
 * The heavy document libraries live only in this server module, so they never
 * ship to the client. The candidate's name is read server-side rather than
 * trusted from the client.
 */
export async function renderTailoredDoc(input: {
  content: TailorContent;
  mode: TailorMode;
  jobTitle: string;
  company: string;
  format: DocFormat;
}): Promise<RenderedDoc | TailorError> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: 'You must be signed in to download a document.' };

  const { data: profile } = await supabase
    .from('profiles')
    .select('full_name')
    .eq('id', user.id)
    .maybeSingle();

  const meta: DocMeta = {
    candidateName: profile?.full_name ?? null,
    jobTitle: input.jobTitle,
    company: input.company,
    kind: input.mode === 'cover_letter' ? 'cover_letter' : 'resume',
  };

  const renderable: RenderableContent = input.content;

  try {
    const buffer =
      input.format === 'docx'
        ? await renderDocx(renderable, meta)
        : await renderPdf(renderable, meta);

    const kindLabel = meta.kind === 'cover_letter' ? 'CoverLetter' : 'Resume';
    const safe = (s: string) => s.replace(/[^\w]+/g, '_').replace(/^_+|_+$/g, '') || 'Document';
    const filename = `${safe(input.company)}_${safe(input.jobTitle)}_${kindLabel}.${input.format}`;

    return { base64: buffer.toString('base64'), filename, mime: MIME[input.format] };
  } catch (err) {
    console.error('[renderTailoredDoc] render failed', err);
    return { error: 'Could not build the document. Please try again.' };
  }
}

/**
 * Pull the JSON object out of a model response. Handles a ```json fence
 * (closed or, if the output truncated, unclosed) and trims to the outermost
 * braces so trailing prose can't break the parse.
 */
function extractJsonObject(raw: string): string {
  let s = raw.trim();
  const fenced = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced) {
    s = fenced[1];
  } else {
    s = s.replace(/^```(?:json)?\s*/i, '');
  }
  const first = s.indexOf('{');
  const last = s.lastIndexOf('}');
  return first !== -1 && last > first ? s.slice(first, last + 1) : s;
}

// ─────────────────────────────────────────────────────────────────────────────
// PROMPT BUILDERS
// ─────────────────────────────────────────────────────────────────────────────

function buildSystemPrompt(mode: TailorMode): string {
  const shared = `
You are an expert resume writer who specialises in Stanford OCS single-column format and ATS optimisation.

STANFORD OCS FORMAT RULES (non-negotiable):
• Single column — never two columns, never tables, never graphics
• Section headers: PROFESSIONAL SUMMARY | PROFESSIONAL EXPERIENCE | EDUCATION | CORE COMPETENCIES & SKILLS
• Each role: bold title left, dates right; employer + location below on a separate line; 3-6 action-verb + metric bullets
• Bullets start with a strong past-tense action verb (Engineered, Led, Reduced…)
• No personal pronouns; no "Responsible for"; no soft-skill fluff without evidence
• Arial 10-11pt, 1" margins (handled by the export; do not describe formatting in the text)

HONESTY (non-negotiable):
• Use ONLY experience, skills, employers, dates and metrics found in the candidate's resume text below
• Never invent a role, skill, credential, employer, date or number the candidate did not provide
• Do not add bullets for skills the candidate cannot evidence — surface those in gap_analysis instead

ATS RULES:
• Mirror exact keywords from the job description — do not paraphrase what the posting states
• Use standard section headers only (see above)
• Expand abbreviations the posting may not recognise (AI → Artificial Intelligence where ambiguous)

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
      `\n\nYou are writing a COVER LETTER (not a resume). Output JSON only — no prose outside the object.`
    );
  }

  return (
    shared +
    `\n\nYou are ${mode === 'polish' ? 'lightly editing' : 'fully rewriting'} a RESUME. Output JSON only — no prose outside the object.`
  );
}

function buildUserPrompt(args: {
  mode: TailorMode;
  candidateName: string | null;
  signal: ReturnType<typeof mergeSignal>;
  rawText: string;
  job: {
    title: string;
    company: string;
    location: string | null;
    description: string | null;
    synopsis: string | null;
  };
  matchScore: number | null;
  focusAreas: string[];
  requirements: PostingRequirement[];
}): string {
  const { mode, candidateName, signal, rawText, job, matchScore, focusAreas, requirements } = args;

  const profileSummary = [
    candidateName ? `Candidate: ${candidateName}` : null,
    signal.titles.length ? `Recent titles: ${signal.titles.slice(0, 3).join(', ')}` : null,
    signal.years_experience != null ? `Years of experience: ${signal.years_experience}` : null,
    signal.seniority ? `Seniority: ${signal.seniority}` : null,
    signal.location ? `Location: ${signal.location}` : null,
    signal.skills.length ? `Skills: ${signal.skills.slice(0, 15).join(', ')}` : null,
    signal.industries.length ? `Industries: ${signal.industries.slice(0, 5).join(', ')}` : null,
  ]
    .filter(Boolean)
    .join('\n');

  const scoreNote = matchScore != null ? `\nCurrent match score: ${matchScore}/100` : '';

  const requirementLines = requirements.length
    ? '\n\nWHAT THE POSTING ASKS FOR (structured — mirror these exact terms where the candidate can back them up):\n' +
      requirements
        .map((r) => {
          const yrs = r.years ? ` (${r.years}y)` : '';
          return `• [${r.kind}] ${r.label}${yrs}`;
        })
        .join('\n')
    : '';

  const focusNote = focusAreas.length
    ? `\n\nWEAKEST MATCH DIMENSIONS (the scorer flagged these — prioritise strengthening them honestly): ${focusAreas.join(
        ', ',
      )}`
    : '';

  const jobSection = [
    `JOB: ${job.title} at ${job.company}${job.location ? ` (${job.location})` : ''}`,
    job.synopsis ? `Synopsis: ${job.synopsis}` : null,
    job.description ? `\nJob Description:\n${job.description}` : null,
  ]
    .filter(Boolean)
    .join('\n');

  const schema =
    mode === 'cover_letter'
      ? `{
  "body": "<full cover letter text>",
  "ats_score": <0-100>,
  "human_score": <0-100>,
  "keywords_matched": ["<term>", ...],
  "keywords_missing": ["<term>", ...],
  "gap_analysis": ["<one sentence per gap>", ...]
}`
      : `{
  "summary": "<2-3 sentence professional summary>",
  "experience": [
    {
      "role": "<Job Title>",
      "org": "<Employer Name>",
      "dates": "<Month YYYY – Month YYYY>",
      "location": "<City, ST>",
      "bullets": ["<action verb + metric>", ...]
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
  "ats_score": <0-100>,
  "human_score": <0-100>,
  "keywords_matched": ["<term>", ...],
  "keywords_missing": ["<term>", ...],
  "gap_analysis": ["<one sentence per gap>", ...]
}`;

  return `
CANDIDATE PROFILE:
${profileSummary}${scoreNote}

CANDIDATE RESUME (raw text — the only source of truth for their experience):
${rawText || '(No resume text available — use the profile above.)'}

${jobSection}${requirementLines}${focusNote}

TASK: ${
    mode === 'polish'
      ? "Lightly edit the resume above to better match this job. Preserve the candidate's voice and existing structure; swap in exact keywords from the posting and sharpen bullets with metrics the resume already provides."
      : mode === 'rewrite'
        ? 'Fully rewrite the resume in Stanford OCS format, tailored for this specific role. Reorder bullets by relevance to the posting. Do not add skills or experience the candidate cannot evidence; note genuine gaps in gap_analysis only.'
        : "Write a 3-4 paragraph cover letter addressing this specific role. Open with why this company/role, address 2-3 specific requirements using the candidate's evidence, address the single most significant gap honestly, close with a clear call to action. Professional but direct — no filler."
  }

Return ONLY valid JSON matching this schema (no markdown prose, no explanation outside the object):
\`\`\`json
${schema}
\`\`\`
`.trim();
}
