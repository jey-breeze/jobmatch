import { z } from 'zod';
import { completeText } from '@/lib/llm';
import type { DescriptionSection } from '@/lib/types';

const SectionSchema = z.object({
  heading: z.string(),
  paragraphs: z.array(z.string()).default([]),
  bullets: z.array(z.string()).default([]),
});
const FormatSchema = z.object({ sections: z.array(SectionSchema) });

const SYSTEM = `You reformat a raw job posting into clean, professional sections for on-screen display.

You reorganize the existing text — you never summarize it, drop requirements, or invent details. Preserve the posting's own wording; only lightly clean formatting artifacts (stray whitespace, run-together sentences). Return only JSON.`;

function buildPrompt(description: string): string {
  return `Reorganize this job description into 2-5 clearly-titled sections for a candidate to read.

Rules:
- Preserve all substantive content. Do not summarize, shorten, or omit responsibilities, requirements, or qualifications.
- Choose natural section headings that fit this posting. Common ones: Overview, What you'll do, What we're looking for, Nice to have, Benefits, About the company. Not every posting has every section — only use headings the content supports.
- Use bullets for lists (responsibilities, requirements, perks) and short paragraphs for prose (overview, company blurb).
- Drop pure boilerplate: equal-opportunity/legal statements, "how to apply" instructions, and recruiter disclaimers.
- Keep the company's own wording; don't paraphrase into generic text.

Return ONLY this JSON shape, with no prose and no code fences:
{"sections":[{"heading":"string","paragraphs":["string"],"bullets":["string"]}]}
Each section uses paragraphs, bullets, or both; use [] for whichever it does not need.

Job description:
"""
${description}
"""`;
}

/** Strips a ```json … ``` fence if the model wrapped its output in one. */
function unfence(text: string): string {
  const fenced = text.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/);
  return (fenced ? fenced[1] : text).trim();
}

/**
 * Reformats a raw job description into clean sections via Haiku. Returns null
 * when the LLM is disabled, the call fails, or the output doesn't parse — the
 * caller then falls back to the raw text. Never throws.
 */
export async function reformatDescription(
  description: string,
): Promise<DescriptionSection[] | null> {
  const text = await completeText({
    system: SYSTEM,
    prompt: buildPrompt(description),
    label: 'description-format',
  });
  if (!text) return null;

  try {
    const parsed = FormatSchema.safeParse(JSON.parse(unfence(text)));
    if (!parsed.success) {
      console.error('[description-format] output did not match schema');
      return null;
    }
    // Drop any empty sections the model may have emitted.
    const sections = parsed.data.sections.filter(
      (s) => s.paragraphs.length > 0 || s.bullets.length > 0,
    );
    return sections.length > 0 ? sections : null;
  } catch {
    console.error('[description-format] output was not valid JSON');
    return null;
  }
}
