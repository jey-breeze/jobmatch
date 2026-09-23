/**
 * What the interviewer actually says, given a turn decision. Deterministic in
 * v1: the follow-ups are fixed lines and an advance is a short acknowledgment
 * plus the next question, verbatim. An LLM-phrased interviewer is a later polish
 * and must not change the decision logic, so phrasing lives here, apart from the
 * turn engine.
 */

import type { CoachQuestion, TurnDecision } from '@/lib/types';

/** Two to five words, rotated so the interviewer does not repeat one ack. */
const ACKS = ['Got it.', 'Thanks.', 'Makes sense.', 'Understood.', 'Okay, thank you.'];

const FOLLOWUP_INCIDENT =
  'Can you give me one specific time that happened? Where were you, and what did you actually do?';
const FOLLOWUP_RESULT = 'And what came of it? What changed because of what you did?';
const FOLLOWUP_CONCISE = 'Give me the thirty second version of that.';
const CLOSING = "That's everything I wanted to cover. Give me a moment to pull your feedback together.";

/**
 * The three follow-up lines, fixed and identical for every user. The voice
 * action pre-warms their synthesized audio so a follow-up never waits on TTS.
 */
export const DETERMINISTIC_FOLLOWUP_LINES = [FOLLOWUP_INCIDENT, FOLLOWUP_RESULT, FOLLOWUP_CONCISE];

export function interviewerLine(
  decision: TurnDecision,
  nextQuestion: CoachQuestion | null,
  ackSeed: number,
): string {
  switch (decision.kind) {
    case 'followup_incident':
      return FOLLOWUP_INCIDENT;
    case 'followup_result':
      return FOLLOWUP_RESULT;
    case 'followup_concise':
      return FOLLOWUP_CONCISE;
    case 'advance':
      if (!nextQuestion) return CLOSING;
      return `${ACKS[Math.abs(ackSeed) % ACKS.length]} ${nextQuestion.text}`;
    case 'end':
      return CLOSING;
  }
}
