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

export const LLM_MODEL = 'claude-opus-5';

/**
 * Match scoring runs once per (user, new job) and, unthrottled, dominates the
 * Anthropic bill — see PLAN-Aug25.md Phase 0. Haiku is materially cheaper and
 * plenty for a bounded 0-100 relevance call; keep Opus for the low-volume,
 * higher-stakes resume parse.
 */
export const MATCH_LLM_MODEL = 'claude-haiku-4-5-20251001';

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
  /** Defaults to LLM_MODEL; pass MATCH_LLM_MODEL (or another) to override. */
  model?: string;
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
  model = LLM_MODEL,
}: StructuredCallOptions<T>): Promise<z.infer<T> | null> {
  if (!isLlmEnabled()) return null;

  try {
    const response = await getClient().messages.parse({
      model,
      max_tokens: maxTokens,
      system,
      output_config: {
        effort,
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
