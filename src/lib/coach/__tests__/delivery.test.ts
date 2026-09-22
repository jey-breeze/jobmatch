import { describe, it, expect } from 'vitest';
import { deliveryStats } from '../delivery';
import type { CoachTurn } from '@/lib/types';

const turn = (over: Partial<CoachTurn>): CoachTurn => ({
  id: 'id',
  session_id: 's',
  user_id: 'u',
  idx: 0,
  role: 'candidate',
  kind: 'answer',
  question_id: null,
  text: '',
  duration_ms: null,
  latency_ms: null,
  classification: null,
  created_at: '',
  ...over,
});

describe('deliveryStats', () => {
  it('computes totals, mean, and longest across answers only', () => {
    const stats = deliveryStats([
      turn({ text: 'one two three four' }),
      turn({ role: 'interviewer', kind: 'question', text: 'ignored interviewer words here' }),
      turn({ text: 'a b' }),
      turn({ kind: 'pause', text: 'moment' }),
    ]);
    expect(stats.totalWords).toBe(6);
    expect(stats.meanWordsPerAnswer).toBe(3);
    expect(stats.longestAnswerWords).toBe(4);
  });

  it('counts fillers, including bare "like," but not "like" as a verb', () => {
    const stats = deliveryStats([
      turn({ text: 'um so it was, like, big and you know sort of done' }),
      turn({ text: 'I really like Postgres and actually shipped it' }),
    ]);
    // um, like,, you know, sort of, actually = 5. "like Postgres" is not counted.
    expect(stats.fillerCount).toBe(5);
  });

  it('reports words per minute only when every answer is timed', () => {
    const words = Array(75).fill('word').join(' ');
    const timed = deliveryStats([
      turn({ text: words, duration_ms: 30000 }),
      turn({ text: words, duration_ms: 30000 }),
    ]);
    expect(timed.wordsPerMinute).toBe(150); // 150 words over 60s

    const untimed = deliveryStats([turn({ text: words, duration_ms: 30000 }), turn({ text: words })]);
    expect(untimed.wordsPerMinute).toBeNull();
  });

  it('is all zeros with no answers', () => {
    const stats = deliveryStats([turn({ role: 'interviewer', kind: 'question', text: 'hello there' })]);
    expect(stats).toMatchObject({ totalWords: 0, meanWordsPerAnswer: 0, longestAnswerWords: 0, fillerCount: 0, wordsPerMinute: null });
  });
});
