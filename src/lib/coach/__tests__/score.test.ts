import { describe, it, expect, vi } from 'vitest';

// No key: scoreSession must return delivery-only feedback without a network call.
vi.mock('@/lib/llm', () => ({
  isLlmEnabled: () => false,
  structured: vi.fn(async () => null),
  SONNET_MODEL: 'claude-sonnet-5',
}));

import { factGuard, scoreSession } from '../score';
import { buildBrief } from '@/lib/documents/brief';
import { mergeSignal, readOverrides } from '@/lib/resume/signal-merge';
import type { CoachPlan, CoachTurn } from '@/lib/types';

describe('factGuard', () => {
  const corpus = 'i led a team of six and grew revenue by 40% using postgres at acme'.toLowerCase();

  it('keeps a rewrite whose proper nouns and numbers are in the corpus', () => {
    const r = 'I led a team of six at Acme and grew revenue by 40% with Postgres.';
    expect(factGuard(r, corpus)).toBe(r);
  });

  it('drops a rewrite citing an employer not in the corpus', () => {
    expect(factGuard('I did the same work at Salesforce.', corpus)).toBeNull();
  });

  it('drops a rewrite citing a number not in the corpus', () => {
    expect(factGuard('I grew revenue by 85% in a quarter.', corpus)).toBeNull();
  });

  it('does not flag sentence-initial common words', () => {
    expect(factGuard('The team shipped it. Then we moved on.', 'team shipped it we moved on')).toBe(
      'The team shipped it. Then we moved on.',
    );
  });

  it('passes null through', () => {
    expect(factGuard(null, corpus)).toBeNull();
  });
});

describe('scoreSession with no key', () => {
  const turn = (over: Partial<CoachTurn>): CoachTurn => ({
    id: 'id',
    session_id: 's',
    user_id: 'u',
    idx: 0,
    role: 'candidate',
    kind: 'answer',
    question_id: 'q1',
    text: '',
    duration_ms: null,
    latency_ms: null,
    classification: null,
    created_at: '',
    ...over,
  });

  const brief = buildBrief({
    candidate: mergeSignal(null, readOverrides(null)),
    role: {
      jobId: 'j',
      title: 'PM',
      company: 'Acme',
      location: null,
      remoteMode: null,
      seniorityLevel: null,
      employmentType: 'full_time',
      url: null,
      postedAt: null,
      synopsis: null,
      description: null,
    },
    asks: [],
    rows: [],
    score: null,
  });

  const plan: CoachPlan = {
    questions: [],
    briefSnapshot: { jobTitle: 'PM', company: 'Acme', gapLabels: [], strengthLabels: [] },
    generatedBy: 'template',
    createdAt: '',
  };

  it('still ends with delivery stats and scoredBy none', async () => {
    const fb = await scoreSession(brief.candidate, plan, [turn({ text: 'one two three' })], '');
    expect(fb.scoredBy).toBe('none');
    expect(fb.answers).toEqual([]);
    expect(fb.delivery.totalWords).toBe(3);
  });
});
