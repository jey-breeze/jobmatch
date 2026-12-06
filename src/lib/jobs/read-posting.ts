import 'server-only';

import { z } from 'zod';
import { structured, isLlmEnabled } from '@/lib/llm';
import { EXPERIENCE_AREAS } from '@/lib/experience-areas';

/**
 * One read of a job description, producing everything the decision card needs
 * from its prose.
 *
 * Deliberately a single call. Reading ~940 tokens of description is the whole
 * cost; a second pass to extract requirements would double the bill to reread
 * text we already paid for. Synopsis and requirements come out together.
 *
 * The output describes the POSTING only — never the reader. Whether someone
 * meets a requirement is decided in code against their resume, so this result
 * is generated once per job and shared by every user, and stays correct when
 * a resume changes.
 */

/** How a requirement can be checked, which decides how a miss is reported. */
export const REQUIREMENT_KINDS = ['credential', 'domain', 'tool'] as const;
export type RequirementKind = (typeof REQUIREMENT_KINDS)[number];

export const postingRequirementSchema = z.object({
  /** The ask, in the posting's own terms, trimmed to something readable. */
  label: z.string(),
  kind: z.enum(REQUIREMENT_KINDS),
  /**
   * For credentials and domains: which area of work it concerns.
   *
   * `catch`, not `default`: the SDK sends the list to the model as a hint in
   * the field's description rather than a hard constraint, so the model
   * sometimes names an area that isn't on it. That used to fail the whole
   * read (95 times in the 3 days to 2026-11-24, mostly in the nightly run),
   * throwing away a paid call and every other requirement with it. An unknown
   * area now reads as "any experience counts", which is what null means.
   */
  area: z.enum(EXPERIENCE_AREAS).nullable().catch(null),
  /** For a years-of-experience credential: the number asked for. */
  years: z.number().nullable().default(null),
});

export type PostingRequirement = z.infer<typeof postingRequirementSchema>;

/** Most requirements a read keeps; the card has room for no more. */
export const MAX_POSTING_REQUIREMENTS = 8;

/**
 * No `.max()` on the array, on purpose. The Anthropic SDK can't send a
 * maximum length to the model (structured outputs don't support it), so it
 * only mentions the limit in the field's description and then enforces it
 * when parsing the reply. A posting the model read into nine requirements
 * then failed to parse, `readPosting` returned null, nothing was saved, and
 * the feed tried the same posting again on every visit: about 5 seconds of
 * failed reads per page load, each one counted against the daily budget.
 * The limit is applied after parsing instead (see readPosting).
 */
export const postingReadSchema = z.object({
  synopsis: z.string(),
  requirements: z.array(postingRequirementSchema).default([]),
});

export type PostingRead = z.infer<typeof postingReadSchema>;

const SYSTEM_PROMPT = `You read one job posting and return two things for a decision card. The reader has
about thirty seconds and cannot see the posting.

"synopsis": one or two sentences saying what the person actually does, and for whom. Concrete and
plain. Strip the posting's marketing voice — no "fast-paced", no "world-class", no "mission-driven".
Never state anything the posting does not.

"requirements": what the posting ASKS FOR. Never judge whether anyone meets it; you are not shown a
candidate. At most 8, most important first.

Each label must be AT MOST 60 CHARACTERS and read as one short line on a card. Compress ruthlessly:
"6–10+ years at intersection of engineering, infrastructure, data, or finance in a cloud-native or
SaaS environment" becomes "6+ years in engineering or finance". Keep the posting's nouns, drop its
qualifiers.

Classify each by how it could be checked against a resume — this decides how a miss is reported, so
it matters more than the wording:

  "credential" — ONLY a countable or documented bar: a number of years, a degree, a named
    certification, a licence, work authorisation. If you cannot point to a number or a document, it
    is not a credential — "technical program management experience" is a domain, not a credential.
    Set "years" when a number of years is asked for, and "area" when those years must be in a
    particular kind of work ("6 years in finance" -> years 6, area finance). Set "area" only when the
    posting names that field outright. A kind of ROLE is not a field: "3+ years in a client-facing
    technical role in SaaS" is not "software engineering" — leave "area" null and keep the posting's
    words in the label. Leave "area" null when any experience counts.
    For a degree, put its subject in the label exactly as asked, keeping "or related field" or "or
    equivalent experience" when the posting says it: "Bachelor's in Business, Finance, or related".
    One degree requirement per posting, the most specific one.

  "domain" — the kind of business or work the experience must be in: healthcare, B2B SaaS, supply
    chain. Use this only when someone who had it would show it on a resume through their employers or
    titles. Set "area" to the closest match.

  "tool" — a named technology, system or method: NetSuite, SQL, Figma, Scrum. People routinely know
    tools they never list, so a missing one is treated as unknown rather than a miss.

Omit anything unfalsifiable. "Strong communicator", "self-starter", "thrives in ambiguity", "passion
for our mission" cannot be checked against a resume and would fill the card with noise. If the
posting is mostly that, return fewer requirements — an empty list is a valid answer.`;

/**
 * Reads a posting. Returns null when the LLM is disabled or the call fails, so
 * every caller falls back to the deterministic facts. Never throws.
 */
export async function readPosting(
  title: string,
  company: string,
  description: string,
): Promise<PostingRead | null> {
  if (!isLlmEnabled()) return null;
  const text = description.trim();
  if (text.length < 200) return null; // too thin to read; facts still apply

  const result = await structured({
    schema: postingReadSchema,
    system: SYSTEM_PROMPT,
    // 6,000 characters is roughly 1,270 tokens and covers the requirements
    // section on all but the longest postings; descriptions are capped at
    // 8,000 at ingest anyway.
    prompt: `${title} at ${company}\n\n${text.slice(0, 6000)}`,
    // Room for a long synopsis and a full list without the reply being cut
    // off mid-JSON, which fails the parse just like an over-long list did.
    maxTokens: 2000,
    label: 'read-posting',
  });
  if (!result) return null;
  return { ...result, requirements: result.requirements.slice(0, MAX_POSTING_REQUIREMENTS) };
}
