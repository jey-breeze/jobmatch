import { z } from 'zod';
import type { AnswerFeedback, CoachPlan, CoachTurn, SessionFeedback } from '@/lib/types';
import type { DocumentBrief } from '@/lib/documents/brief';
import { structured, isLlmEnabled, SONNET_MODEL } from '@/lib/llm';
import { SCORE_SYSTEM } from './prompts/score';
import { deliveryStats } from './delivery';

/**
 * Common words that are capitalized only because they start a sentence. The
 * fact guard would otherwise flag them when they happen not to appear in the
 * corpus. Everything else capitalized (proper nouns) or numeric must be earned.
 */
const COMMON_CAPITALIZED = new Set([
  'the', 'a', 'an', 'i', 'my', 'we', 'our', 'they', 'he', 'she', 'it', 'and', 'but', 'so',
  'then', 'when', 'after', 'before', 'while', 'because', 'however', 'additionally', 'also',
  'finally', 'later', 'once', 'during', 'as', 'at', 'in', 'on', 'to', 'for', 'with', 'this',
  'that', 'these', 'those', 'over', 'within', 'by', 'from', 'if', 'my', 'their', 'there',
  'first', 'second', 'third', 'next', 'eventually', 'ultimately', 'meanwhile',
]);

/**
 * Drop a rewrite that cites anything the candidate did not give us. Extracts
 * capitalized words (proper nouns: employers, tools) and numbers, and if any is
 * absent from the allowed corpus (resume text plus the transcript), returns null
 * and warns. False positives are acceptable; an invented fact is not.
 */
export function factGuard(rewrite: string | null, allowedCorpusLower: string): string | null {
  if (!rewrite) return null;
  const suspects = rewrite.match(/\b[A-Z][A-Za-z]+\b|\b\d[\d.,%]*\b/g) ?? [];
  for (const token of suspects) {
    const t = token.toLowerCase().replace(/[.,%]+$/g, '');
    if (t.length <= 1 || COMMON_CAPITALIZED.has(t)) continue;
    if (!allowedCorpusLower.includes(t)) {
      console.warn(`[coach:score:hallucination] dropped rewrite citing "${token}" not found in resume or transcript`);
      return null;
    }
  }
  return rewrite;
}

const AnswerFeedbackSchema = z.object({
  questionId: z.string(),
  class: z.enum(['story', 'pseudo_story', 'self_description', 'off_topic', 'no_answer']),
  contentScore: z.number(),
  strengths: z.array(z.string()).length(2),
  improvement: z.string(),
  rewrite: z.string().nullable(),
  retryRecommended: z.boolean(),
  alignment: z.enum(['strong', 'partial', 'weak', 'n/a']),
});

const SessionFeedbackSchema = z.object({
  answers: z.array(AnswerFeedbackSchema),
  overall: z.string(),
  retryFirst: z.array(z.string()),
});

/** Candidate answers keyed by the question they answered. */
function answersByQuestion(turns: CoachTurn[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const t of turns) {
    if (t.role === 'candidate' && t.kind === 'answer' && t.question_id && !map.has(t.question_id)) {
      map.set(t.question_id, t.text);
    }
  }
  return map;
}

function buildScorePrompt(
  brief: DocumentBrief,
  plan: CoachPlan,
  answers: Map<string, string>,
  resumeText: string,
): string {
  const c = brief.candidate;
  const summary = [
    c.titles.length ? `Recent titles: ${c.titles.slice(0, 3).join(', ')}` : null,
    c.years_experience != null ? `Years of experience: ${c.years_experience}` : null,
    c.seniority ? `Seniority: ${c.seniority}` : null,
    c.skills.length ? `Skills: ${c.skills.slice(0, 15).join(', ')}` : null,
    c.industries.length ? `Industries: ${c.industries.slice(0, 5).join(', ')}` : null,
  ]
    .filter(Boolean)
    .join('\n');

  const pairs = plan.questions
    .filter((q) => answers.has(q.id))
    .map((q, i) => {
      const target = q.targets ?? '-';
      return `${i + 1}. [id:${q.id} source:${q.source} target:${target}]\nQ: ${q.text}\nA: ${answers.get(q.id)}`;
    })
    .join('\n\n');

  return [
    `ROLE: ${brief.role.title} at ${brief.role.company}`,
    `GAPS: ${plan.briefSnapshot.gapLabels.join(', ') || '(none)'}`,
    `STRENGTHS: ${plan.briefSnapshot.strengthLabels.join(', ') || '(none)'}`,
    '',
    'CANDIDATE:',
    summary,
    '',
    'RESUME (excerpt, the only source of the candidate\'s facts besides their answers):',
    resumeText.slice(0, 4000) || '(none available)',
    '',
    'TRANSCRIPT:',
    pairs,
  ].join('\n');
}

function emptyFeedback(delivery: SessionFeedback['delivery']): SessionFeedback {
  return { answers: [], overall: '', retryFirst: [], delivery, scoredBy: 'none', scoredAt: new Date().toISOString() };
}

/**
 * Score a completed session. Delivery stats are always computed. Content is
 * scored by Sonnet; with no key or on failure, scoredBy is 'none' and the UI
 * shows the transcript and stats and says scoring is unavailable. Every rewrite
 * is passed through the fact guard before it is returned.
 */
export async function scoreSession(
  brief: DocumentBrief,
  plan: CoachPlan,
  turns: CoachTurn[],
  resumeText: string,
): Promise<SessionFeedback> {
  const delivery = deliveryStats(turns);
  if (!isLlmEnabled()) return emptyFeedback(delivery);

  const answers = answersByQuestion(turns);
  if (answers.size === 0) return emptyFeedback(delivery);

  const result = await structured({
    schema: SessionFeedbackSchema,
    system: SCORE_SYSTEM,
    prompt: buildScorePrompt(brief, plan, answers, resumeText),
    model: SONNET_MODEL,
    temperature: 0,
    maxTokens: 6000,
    label: 'coach-score',
  });
  if (!result) return emptyFeedback(delivery);

  const corpus = (resumeText + ' ' + [...answers.values()].join(' ')).toLowerCase();
  const scored: AnswerFeedback[] = result.answers.map((a) => ({
    ...a,
    contentScore: Math.max(0, Math.min(100, Math.round(a.contentScore))),
    strengths: [a.strengths[0], a.strengths[1]],
    rewrite: factGuard(a.rewrite, corpus),
  }));

  return {
    answers: scored,
    overall: result.overall,
    retryFirst: result.retryFirst.slice(0, 3),
    delivery,
    scoredBy: 'llm',
    scoredAt: new Date().toISOString(),
  };
}
