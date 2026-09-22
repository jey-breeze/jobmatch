/**
 * Delivery statistics: how the candidate spoke, as descriptive facts. These are
 * shown to the user but never scored — delivery scoring is the thing every
 * incumbent coach is criticised for, and it draws the neurodivergence critique.
 * The number and the count are the message; the UI adds no colour and no grade.
 *
 * Pure: computed from the candidate turns, no database, no model.
 */

import type { CoachTurn, DeliveryStats } from '@/lib/types';

function countWords(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

/**
 * Filler patterns. "like" only counts when bare and trailing a comma, so
 * "I like Postgres" is not flagged but "it was, like, huge" is. "you know",
 * "sort of" and "kind of" are the multi-word hedges; the rest are single words.
 */
const FILLER_PATTERNS: RegExp[] = [
  /\bum\b/g,
  /\buh\b/g,
  /\blike,/g,
  /\byou know\b/g,
  /\bsort of\b/g,
  /\bkind of\b/g,
  /\bbasically\b/g,
  /\bactually\b/g,
];

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

/** Candidate turns that are actual spoken answers (not pauses). */
function answerTurns(turns: CoachTurn[]): CoachTurn[] {
  return turns.filter((t) => t.role === 'candidate' && (t.kind === 'answer' || t.kind === 'retry'));
}

export function deliveryStats(turns: CoachTurn[]): DeliveryStats {
  const answers = answerTurns(turns);
  const wordCounts = answers.map((t) => countWords(t.text));
  const totalWords = wordCounts.reduce((a, b) => a + b, 0);
  const count = answers.length;

  const combined = answers.map((t) => t.text.toLowerCase()).join(' ');
  const fillerCount = FILLER_PATTERNS.reduce((sum, re) => sum + (combined.match(re)?.length ?? 0), 0);

  // Words per minute only when every answer carries a duration (voice mode).
  const allTimed = count > 0 && answers.every((t) => typeof t.duration_ms === 'number' && t.duration_ms > 0);
  const totalMs = allTimed ? answers.reduce((a, t) => a + (t.duration_ms ?? 0), 0) : 0;

  return {
    totalWords,
    meanWordsPerAnswer: count > 0 ? Math.round(totalWords / count) : 0,
    longestAnswerWords: wordCounts.length > 0 ? Math.max(...wordCounts) : 0,
    fillerCount,
    fillerPerHundred: totalWords > 0 ? round1((fillerCount / totalWords) * 100) : 0,
    wordsPerMinute: allTimed && totalMs > 0 ? Math.round(totalWords / (totalMs / 60000)) : null,
  };
}
