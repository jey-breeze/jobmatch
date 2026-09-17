// Build-time guard — ANTHROPIC_API_KEY must never be reachable from a Client
// Component. See the same note in src/lib/supabase/service.ts.
import 'server-only';

import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import type { z } from 'zod';

/** Cheap model for high-volume, low-stakes work (e.g. reformatting descriptions). */
export const HAIKU_MODEL = 'claude-haiku-4-5';
export const SONNET_MODEL = 'claude-sonnet-4-5';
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

const EXTRACTION_TEMPERATURE = 0;

export interface StructuredCallOptions<T extends z.ZodType> {
  schema: T;
  system: string;
  prompt: string;
  model?: string;
  effort?: 'low' | 'medium' | 'high';
  maxTokens?: number;
  temperature?: number;
  label: string;
}

export async function structured<T extends z.ZodType>({
  schema,
  system,
  prompt,
  model,
  effort = 'low',
  maxTokens = 4096,
  temperature = EXTRACTION_TEMPERATURE,
  label,
}: StructuredCallOptions<T>): Promise<z.infer<T> | null> {
  if (!isLlmEnabled()) return null;

  const modelToUse = model ?? LLM_MODEL;

  try {
    const response = await getClient().messages.parse({
      model: modelToUse,
      max_tokens: maxTokens,
      temperature,
      system,
      output_config: {
        ...(modelToUse.includes('haiku') ? {} : { effort }),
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
    console.error(`[llm:${label}] call failed`, error);
    return null;
  }
}

export interface StructuredPdfOptions<T extends z.ZodType> {
  schema: T;
  system: string;
  prompt: string;
  pdfBase64: string;
  model?: string;
  maxTokens?: number;
  temperature?: number;
  label: string;
}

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
  label: string;
}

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
