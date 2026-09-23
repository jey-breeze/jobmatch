import { describe, expect, it } from 'vitest';
import {
  countDueActions,
  formatActionDate,
  groupByStage,
  normalizeActionInput,
  type ApplicationCard,
} from '../board';

function card(partial: Partial<ApplicationCard>): ApplicationCard {
  return {
    id: 'a',
    jobId: 'j',
    title: 'Customer Success Manager',
    company: 'Ramp',
    url: null,
    score: 80,
    stage: 'saved',
    nextActionDate: null,
    nextActionNote: null,
    stageEnteredAt: null,
    coachSessions: 0,
    ...partial,
  };
}

describe('groupByStage', () => {
  it('returns all five columns in pipeline order, even when empty', () => {
    const cols = groupByStage([]);
    expect(cols.map((c) => c.stage)).toEqual(['saved', 'applied', 'interview', 'offer', 'closed']);
    expect(cols.every((c) => c.cards.length === 0)).toBe(true);
  });

  it('places each card in its stage column', () => {
    const cols = groupByStage([
      card({ id: '1', stage: 'saved' }),
      card({ id: '2', stage: 'interview' }),
      card({ id: '3', stage: 'interview' }),
    ]);
    const byStage = Object.fromEntries(cols.map((c) => [c.stage, c.cards.map((x) => x.id)]));
    expect(byStage.saved).toEqual(['1']);
    expect(byStage.interview).toEqual(['2', '3']);
    expect(byStage.applied).toEqual([]);
  });
});

describe('countDueActions', () => {
  const today = '2026-08-19';

  it('counts cards whose next action is due on or before today', () => {
    const n = countDueActions(
      [
        card({ nextActionDate: '2026-08-18', stage: 'applied' }), // overdue
        card({ nextActionDate: '2026-08-19', stage: 'applied' }), // due today
        card({ nextActionDate: '2026-08-25', stage: 'applied' }), // future
        card({ nextActionDate: null, stage: 'applied' }), // none
      ],
      today,
    );
    expect(n).toBe(2);
  });

  it('excludes closed cards even if their action date is past', () => {
    const n = countDueActions([card({ nextActionDate: '2026-08-10', stage: 'closed' })], today);
    expect(n).toBe(0);
  });
});

describe('formatActionDate', () => {
  const today = '2026-08-19';

  it('labels past, present, and future dates', () => {
    expect(formatActionDate('2026-08-18', today)).toBe('overdue');
    expect(formatActionDate('2026-08-19', today)).toBe('due today');
    expect(formatActionDate('2026-08-24', today)).toBe('Aug 24');
  });
});

describe('normalizeActionInput', () => {
  it('keeps a valid date and trimmed note', () => {
    expect(normalizeActionInput('2026-08-24', '  follow up  ')).toEqual({
      date: '2026-08-24',
      note: 'follow up',
    });
  });

  it('nulls out an empty or malformed date and an empty note', () => {
    expect(normalizeActionInput('', '')).toEqual({ date: null, note: null });
    expect(normalizeActionInput('not-a-date', 'ping')).toEqual({ date: null, note: 'ping' });
    expect(normalizeActionInput('2026-08-24', '   ')).toEqual({ date: '2026-08-24', note: null });
  });
});
