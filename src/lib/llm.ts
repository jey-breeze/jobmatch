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

export interface StructuredCallOptions<T extends z.ZodType> {
  schema: T;
  system: string;
  prompt: string;
  /** Thinking depth / token spend. Scoring runs hot, so it defaults to 'low'. */
  effort?: 'low' | 'medium' | 'high';
  maxTokens?: number;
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
  label,
}: StructuredCallOptions<T>): Promise<z.infer<T> | null> {
  if (!isLlmEnabled()) return null;

  try {
    const response = await getClient().messages.parse({
      model: LLM_MODEL,
      max_tokens: maxTokens,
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
