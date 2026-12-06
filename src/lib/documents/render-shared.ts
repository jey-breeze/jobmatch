/**
 * Shared shapes for rendering a tailored document to PDF or Word.
 *
 * The renderers build from the *structured* fields (summary, experience,
 * education, skills) or the cover-letter `body` — never from a model-emitted
 * `raw` blob. That keeps the download faithful to what the preview shows and
 * means the model never has to write the whole resume twice.
 */

export interface RenderExperience {
  role: string;
  org: string;
  dates: string;
  location: string;
  bullets: string[];
}

export interface RenderEducation {
  degree: string;
  school: string;
  dates: string;
  location: string;
}

export interface RenderSkillGroup {
  label: string;
  text: string;
}

export interface RenderableContent {
  summary?: string;
  experience?: RenderExperience[];
  education?: RenderEducation[];
  skills?: RenderSkillGroup[];
  /** Cover-letter prose. Present instead of the resume fields. */
  body?: string;
  /** Fallback plain text, used only when nothing structured is available. */
  raw?: string;
}

export interface DocMeta {
  candidateName: string | null;
  jobTitle: string;
  company: string;
  kind: 'resume' | 'cover_letter';
}

/** True when the content carries enough structure to render a real resume. */
export function hasStructuredResume(content: RenderableContent): boolean {
  return Boolean(
    content.summary ||
      content.experience?.length ||
      content.education?.length ||
      content.skills?.length,
  );
}

export const SECTION_TITLES = {
  summary: 'Professional Summary',
  experience: 'Professional Experience',
  education: 'Education',
  skills: 'Core Competencies & Skills',
} as const;
