import { z } from 'zod';
import type { AnswerClassification, CoachQuestion } from '@/lib/types';
import { structured, isLlmEnabled, HAIKU_MODEL } from '@/lib/llm';
import { CLASSIFY_SYSTEM } from './prompts/classify';

/** Deterministic word count — never delegated to the model. */
export function countWords(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

/**
 * The safe classification when there is no key or the call fails: treat the
 * answer as a complete story so the deterministic path never pushes back on
 * something it could not actually judge. specificityNote records that it was
 * not classified.
 */
export function unclassified(wordCount: number): AnswerClassification {
  return { class: 'story', hasAction: true, hasResult: true, wordCount, specificityNote: 'unclassified' };
}

const ClassificationSchema = z.object({
  class: z.enum(['story', 'pseudo_story', 'self_description', 'off_topic', 'no_answer']),
  hasAction: z.boolean(),
  hasResult: z.boolean(),
  specificityNote: z.string(),
});

function buildClassifyPrompt(question: CoachQuestion, answerText: string): string {
  return [`QUESTION: ${question.text}`, '', `ANSWER: ${answerText.trim() || '(no answer given)'}`].join('\n');
}

/**
 * Classify one answer. wordCount is always computed here; the class and the
 * action/result flags come from Haiku at temperature 0. Returns the safe
 * unclassified result with no key or on failure, so classification never blocks
 * a turn and never invents a reason to push back.
 */
export async function classifyAnswer(
  question: CoachQuestion,
  answerText: string,
  allowLlm = true,
): Promise<AnswerClassification> {
  const wordCount = countWords(answerText);
  // `allowLlm` is false when the per-user daily coach budget is spent: fall back
  // to the safe unclassified result so the turn advances without a model call.
  if (!allowLlm || !isLlmEnabled()) return unclassified(wordCount);

  const result = await structured({
    schema: ClassificationSchema,
    system: CLASSIFY_SYSTEM,
    prompt: buildClassifyPrompt(question, answerText),
    model: HAIKU_MODEL,
    temperature: 0,
    label: 'coach-classify',
  });
  if (!result) return unclassified(wordCount);

  return {
    class: result.class,
    hasAction: result.hasAction,
    hasResult: result.hasResult,
    wordCount,
    specificityNote: result.specificityNote,
  };
}
