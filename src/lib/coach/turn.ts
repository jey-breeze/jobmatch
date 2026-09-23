/**
 * The turn engine: decide what the interviewer does after an answer, and phrase
 * it. decideTurn is pure and is where the anti-sycophancy lives — it pushes from
 * a self-description toward any incident first, then from an incident toward a
 * result, and never more than once per question. nextTurn wires the classifier,
 * the decision, and the phrasing together for a Server Action to call.
 */

import type { AnswerClassification, CoachPlan, CoachQuestion, TurnDecision } from '@/lib/types';
import { classifyAnswer } from './classify';
import { interviewerLine } from './prompts/interviewer';

/** Above this an answer is long enough to ask for the short version. */
const LONG_ANSWER_WORDS = 260;

/**
 * Decide the next move. Rules apply in order; every follow-up requires
 * priorFollowups === 0, which enforces at most one follow-up per question.
 */
export function decideTurn(
  question: CoachQuestion,
  classification: AnswerClassification,
  priorFollowups: number,
  remainingQuestions: number,
): TurnDecision {
  const advanceOrEnd: TurnDecision = remainingQuestions === 0 ? { kind: 'end' } : { kind: 'advance' };
  const { class: cls, hasResult, wordCount } = classification;

  // Never argue with a non-answer or an off-topic answer.
  if (cls === 'no_answer' || cls === 'off_topic') return advanceOrEnd;

  const firstFollowup = priorFollowups === 0;

  // Push from self-description toward any incident first...
  if (firstFollowup && question.expectStory && cls === 'self_description') {
    return { kind: 'followup_incident' };
  }
  // ...then from a vague incident toward a result.
  if (firstFollowup && question.expectStory && cls === 'pseudo_story') {
    return { kind: 'followup_result' };
  }
  if (firstFollowup && cls === 'story' && !hasResult) {
    return { kind: 'followup_result' };
  }
  // A delivery nudge, independent of content: too long, ask for the short cut.
  if (firstFollowup && wordCount > LONG_ANSWER_WORDS) {
    return { kind: 'followup_concise' };
  }

  return advanceOrEnd;
}

export interface TurnState {
  plan: CoachPlan;
  /** Index of the question just answered. */
  currentIndex: number;
  /** Follow-ups already asked on the current question (0 or 1). */
  priorFollowups: number;
  answerText: string;
  /** False when the per-user daily coach LLM budget is spent; classification
   *  then falls back to the deterministic path. Defaults to allowed. */
  allowLlm?: boolean;
}

export interface TurnResult {
  decision: TurnDecision;
  classification: AnswerClassification;
  interviewerText: string;
  /** The question the next answer belongs to: the same one on a follow-up, the
   *  next one on advance, null when the session ends. */
  nextQuestionId: string | null;
}

/** Classify, decide, phrase. The only async part is the classifier. */
export async function nextTurn(state: TurnState): Promise<TurnResult> {
  const { plan, currentIndex, priorFollowups, answerText, allowLlm = true } = state;
  const currentQuestion = plan.questions[currentIndex];
  const remainingQuestions = plan.questions.length - currentIndex - 1;

  const classification = await classifyAnswer(currentQuestion, answerText, allowLlm);
  const decision = decideTurn(currentQuestion, classification, priorFollowups, remainingQuestions);

  const isFollowup =
    decision.kind === 'followup_incident' ||
    decision.kind === 'followup_result' ||
    decision.kind === 'followup_concise';

  const nextQuestion = decision.kind === 'advance' ? plan.questions[currentIndex + 1] ?? null : null;
  const interviewerText = interviewerLine(decision, nextQuestion, currentIndex);

  const nextQuestionId = isFollowup
    ? currentQuestion.id
    : decision.kind === 'advance'
      ? nextQuestion?.id ?? null
      : null;

  return { decision, classification, interviewerText, nextQuestionId };
}
