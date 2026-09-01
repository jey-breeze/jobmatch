// Build-time guard — ANTHROPIC_API_KEY must never be reachable from a Client
// Component. See the same note in src/lib/supabase/service.ts.
import 'server-only';

import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import type { z } from 'zod';

/**
 * Guarded Claude client.
 *
 * `ANTHROPIC_API_KEY` may be absent — the app is fully functional without it,
 * falling back to deterministic scoring and heuristic resume parsing. Every
 * caller must check `isLlmEnabled()` first, and `structured()` returns null
 * rather than throwing so a failed call degrades instead of breaking a request.
 */

/** Cheap model for high-volume, low-stakes work (e.g. reformatting descriptions). */
export const HAIKU_MODEL = 'claude-haiku-4-5';
/**
 * Escalation model for vision work Haiku can't read — a skewed, photographed
 * or dense two-column résumé scan. Roughly 2x Haiku's cost per page, so it is
 * only reached after Haiku returns nothing usable, never by default.
 */
export const SONNET_MODEL = 'claude-sonnet-4-5';
/**
 * Model for guarded structured calls (scoring cold-start, resume parsing). On
 * Haiku for cost — these are frequent, low-stakes calls, and both callers fall
 * back to a deterministic path if the model can't deliver. Haiku 4.5 rejects
 * the `effort` param, so structured() omits it for Haiku models.
 */
export const LLM_MODEL = HAIKU_MODEL;

export function isLlmEnabled(): boolean {
  return Boolean(process.env.ANTHROPIC_API_KEY?.trim());
}

let cached: Anthropic | null = null;

function getClient(): Anthropic {
  if (!cached) {
    cached = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
  }
  return cached;
}

/**
 * Every structured call in this app is an extraction: pull what the document
 * says into a fixed schema. There is a right answer, so sampling variance is
 * pure downside — the same résumé parsed twice produced two different home
 * cities and two different degrees, both of which feed matching. Temperature
 * defaults to 0 for that reason; a caller wanting range has to ask for it.
 */
const EXTRACTION_TEMPERATURE = 0;

export interface StructuredCallOptions<T extends z.ZodType> {
  schema: T;
  system: string;
  prompt: string;
  /** Thinking depth / token spend. Scoring runs hot, so it defaults to 'low'. */
  effort?: 'low' | 'medium' | 'high';
  maxTokens?: number;
  /** Sampling temperature. Defaults to 0 — see EXTRACTION_TEMPERATURE. */
  temperature?: number;
  /** Label used in error logs so a failure is traceable to a feature. */
  label: string;
}

/**
 * Run a structured-output call against Claude and return the parsed result.
 * Returns null when the key is missing or the call fails — callers fall back.
 */
export async function structured<T extends z.ZodType>({
  schema,
  system,
  prompt,
  effort = 'low',
  maxTokens = 4096,
  temperature = EXTRACTION_TEMPERATURE,
  label,
}: StructuredCallOptions<T>): Promise<z.infer<T> | null> {
  if (!isLlmEnabled()) return null;

  try {
    const response = await getClient().messages.parse({
      model: LLM_MODEL,
      max_tokens: maxTokens,
      temperature,
      system,
      output_config: {
        // Haiku 4.5 rejects `effort`; only send it for models that support it.
        ...(LLM_MODEL.includes('haiku') ? {} : { effort }),
        format: zodOutputFormat(schema),
      },
      messages: [{ role: 'user', content: prompt }],
    });

    if (response.stop_reason === 'refusal') {
      console.error(`[llm:${label}] request refused`, response.stop_details);
      return null;
    }

    return response.parsed_output ?? null;
  } catch (error) {
    // Never let an LLM failure break the request — the caller falls back.
    console.error(`[llm:${label}] call failed`, error);
    return null;
  }
}

export interface StructuredPdfOptions<T extends z.ZodType> {
  schema: T;
  system: string;
  prompt: string;
  /** Raw PDF bytes, base64-encoded. */
  pdfBase64: string;
  /** Defaults to Haiku; callers escalate to a stronger model on failure. */
  model?: string;
  maxTokens?: number;
  /** Sampling temperature. Defaults to 0 — see EXTRACTION_TEMPERATURE. */
  temperature?: number;
  label: string;
}

/**
 * Structured call over a PDF the model reads visually.
 *
 * This is the OCR path: Claude renders each page and reads it, so it works on
 * scanned résumés that carry no text layer and would otherwise extract to an
 * empty string. Going straight to the structured shape (rather than PDF -> raw
 * text -> a second parse call) halves the cost, since the output is a handful
 * of fields instead of the whole document.
 *
 * Returns null on refusal or error so the caller can escalate or fall back —
 * never throws.
 */
export async function structuredFromPdf<T extends z.ZodType>({
  schema,
  system,
  prompt,
  pdfBase64,
  model = HAIKU_MODEL,
  maxTokens = 2048,
  temperature = EXTRACTION_TEMPERATURE,
  label,
}: StructuredPdfOptions<T>): Promise<z.infer<T> | null> {
  if (!isLlmEnabled()) return null;

  try {
    const response = await getClient().messages.parse({
      model,
      max_tokens: maxTokens,
      temperature,
      system,
      output_config: { format: zodOutputFormat(schema) },
      messages: [
        {
          role: 'user',
          content: [
            {
              type: 'document',
              source: { type: 'base64', media_type: 'application/pdf', data: pdfBase64 },
            },
            { type: 'text', text: prompt },
          ],
        },
      ],
    });

    if (response.stop_reason === 'refusal') {
      console.error(`[llm:${label}] request refused`, response.stop_details);
      return null;
    }

    return response.parsed_output ?? null;
  } catch (error) {
    console.error(`[llm:${label}] call failed`, error);
    return null;
  }
}

export interface HaikuTextOptions {
  system: string;
  prompt: string;
  model?: string;
  maxTokens?: number;
  /** Label used in error logs so a failure is traceable to a feature. */
  label: string;
}

/**
 * Plain text completion (default: Haiku) — no thinking/effort params, since
 * Haiku 4.5 rejects them. Returns the raw text, or null when the key is missing
 * or the call fails, so callers fall back. The caller parses/validates output.
 */
export async function completeText({
  system,
  prompt,
  model = HAIKU_MODEL,
  maxTokens = 2500,
  label,
}: HaikuTextOptions): Promise<string | null> {
  if (!isLlmEnabled()) return null;

  try {
    const response = await getClient().messages.create({
      model,
      max_tokens: maxTokens,
      system,
      messages: [{ role: 'user', content: prompt }],
    });

    if (response.stop_reason === 'refusal') {
      console.error(`[llm:${label}] request refused`, response.stop_details);
      return null;
    }

    const text = response.content
      .filter((block): block is Anthropic.TextBlock => block.type === 'text')
      .map((block) => block.text)
      .join('')
      .trim();

    return text.length > 0 ? text : null;
  } catch (error) {
    console.error(`[llm:${label}] call failed`, error);
    return null;
  }
}
