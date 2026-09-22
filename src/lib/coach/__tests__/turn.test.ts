import { describe, it, expect } from 'vitest';
import { decideTurn } from '../turn';
import { countWords, unclassified } from '../classify';
import { interviewerLine } from '../prompts/interviewer';
import type { AnswerClassification, CoachQuestion } from '@/lib/types';

const gapQ: CoachQuestion = {
  id: 'g',
  text: 'Tell me about X.',
  source: 'gap',
  targets: 'X',
  competency: null,
  expectStory: true,
};
const classicQ: CoachQuestion = { ...gapQ, id: 'c', source: 'classic', targets: null, expectStory: false };

const cls = (over: Partial<AnswerClassification>): AnswerClassification => ({
  class: 'story',
  hasAction: true,
  hasResult: true,
  wordCount: 20,
  specificityNote: '',
  ...over,
});

describe('decideTurn', () => {
  it('never argues with a non-answer or off-topic answer', () => {
    expect(decideTurn(gapQ, cls({ class: 'no_answer' }), 0, 5)).toEqual({ kind: 'advance' });
    expect(decideTurn(gapQ, cls({ class: 'off_topic' }), 0, 5)).toEqual({ kind: 'advance' });
  });

  it('pushes a self-description toward a specific incident', () => {
    expect(decideTurn(gapQ, cls({ class: 'self_description', hasResult: false }), 0, 5)).toEqual({
      kind: 'followup_incident',
    });
  });

  it('advances after a second self-description (one follow-up per question)', () => {
    expect(decideTurn(gapQ, cls({ class: 'self_description', hasResult: false }), 1, 5)).toEqual({
      kind: 'advance',
    });
  });

  it('does not push a self-description on a question that does not expect a story', () => {
    expect(decideTurn(classicQ, cls({ class: 'self_description', hasResult: false }), 0, 5)).toEqual({
      kind: 'advance',
    });
  });

  it('pushes a pseudo-story toward a result', () => {
    expect(decideTurn(gapQ, cls({ class: 'pseudo_story', hasResult: false }), 0, 5)).toEqual({
      kind: 'followup_result',
    });
  });

  it('asks a story with no result for the result', () => {
    expect(decideTurn(gapQ, cls({ class: 'story', hasResult: false }), 0, 5)).toEqual({
      kind: 'followup_result',
    });
  });

  it('asks a very long answer for the short version', () => {
    expect(decideTurn(gapQ, cls({ class: 'story', hasResult: true, wordCount: 300 }), 0, 5)).toEqual({
      kind: 'followup_concise',
    });
  });

  it('does not ask for the short version a second time', () => {
    expect(decideTurn(gapQ, cls({ wordCount: 300 }), 1, 5)).toEqual({ kind: 'advance' });
  });

  it('advances a complete short story', () => {
    expect(decideTurn(gapQ, cls({ class: 'story', hasResult: true, wordCount: 40 }), 0, 5)).toEqual({
      kind: 'advance',
    });
  });

  it('ends instead of advancing when no questions remain', () => {
    expect(decideTurn(gapQ, cls({ class: 'story', hasResult: true }), 0, 0)).toEqual({ kind: 'end' });
  });

  it('never pushes back on the unclassified (no-key) default', () => {
    // A short answer classified with no key advances rather than being challenged.
    expect(decideTurn(gapQ, unclassified(12), 0, 5)).toEqual({ kind: 'advance' });
  });
});

describe('countWords', () => {
  it('counts words and ignores extra whitespace', () => {
    expect(countWords('  one   two three ')).toBe(3);
    expect(countWords('')).toBe(0);
  });
});

describe('unclassified', () => {
  it('is a complete story so nothing is pushed back on', () => {
    expect(unclassified(5)).toEqual({
      class: 'story',
      hasAction: true,
      hasResult: true,
      wordCount: 5,
      specificityNote: 'unclassified',
    });
  });
});

describe('interviewerLine', () => {
  it('returns the fixed incident follow-up', () => {
    expect(interviewerLine({ kind: 'followup_incident' }, null, 0)).toContain('one specific time');
  });

  it('prefixes an acknowledgment before the next question on advance', () => {
    const line = interviewerLine({ kind: 'advance' }, classicQ, 1);
    expect(line.endsWith(classicQ.text)).toBe(true);
    expect(line.length).toBeGreaterThan(classicQ.text.length);
  });

  it('closes on end', () => {
    expect(interviewerLine({ kind: 'end' }, null, 0)).toContain('feedback');
  });
});
