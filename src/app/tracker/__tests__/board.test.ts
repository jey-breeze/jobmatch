import { describe, expect, it } from 'vitest';
import {
  countDueActions,
  formatActionDate,
  groupByStage,
  normalizeActionInput,
  orderColumn,
  readinessNote,
  summarizeCoachSessions,
  type ApplicationCard,
  type CoachSessionSummary,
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
    coach: { sessions: 0, lastContentScore: null, lastPracticedAt: null },
    ...partial,
  };
}

function session(over: Partial<CoachSessionSummary>): CoachSessionSummary {
  return { createdAt: '2026-01-01T00:00:00Z', completedAt: null, meanContentScore: null, ...over };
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

describe('summarizeCoachSessions', () => {
  it('reports zero for no sessions', () => {
    expect(summarizeCoachSessions([])).toEqual({
      sessions: 0,
      lastContentScore: null,
      lastPracticedAt: null,
    });
  });

  it('counts sessions and takes the most recent as last practiced', () => {
    const rows = [
      session({ createdAt: '2026-03-01T10:00:00Z', completedAt: '2026-03-01T10:20:00Z', meanContentScore: 60 }),
      session({ createdAt: '2026-03-05T09:00:00Z', completedAt: '2026-03-05T09:20:00Z', meanContentScore: 72 }),
    ];
    const r = summarizeCoachSessions(rows);
    expect(r.sessions).toBe(2);
    expect(r.lastPracticedAt).toBe('2026-03-05T09:20:00Z');
    expect(r.lastContentScore).toBe(72);
  });

  it('rounds the last scored mean and orders by completed_at then created_at', () => {
    const rows = [
      session({ createdAt: '2026-03-06T09:00:00Z', completedAt: null, meanContentScore: 88.6 }),
      session({ createdAt: '2026-03-05T09:00:00Z', completedAt: '2026-03-05T10:00:00Z', meanContentScore: 40 }),
    ];
    // The uncompleted 03-06 session is the most recent by its created_at.
    const r = summarizeCoachSessions(rows);
    expect(r.lastPracticedAt).toBe('2026-03-06T09:00:00Z');
    expect(r.lastContentScore).toBe(89);
  });

  it('skips unscored sessions when picking the last score but still counts them', () => {
    const rows = [
      session({ createdAt: '2026-03-01T00:00:00Z', completedAt: '2026-03-01T00:10:00Z', meanContentScore: 55 }),
      session({ createdAt: '2026-03-09T00:00:00Z', completedAt: null, meanContentScore: null }),
    ];
    const r = summarizeCoachSessions(rows);
    expect(r.sessions).toBe(2);
    expect(r.lastPracticedAt).toBe('2026-03-09T00:00:00Z');
    expect(r.lastContentScore).toBe(55);
  });
});

describe('readinessNote', () => {
  it('says not practiced when there are no sessions', () => {
    expect(readinessNote({ sessions: 0, lastContentScore: null, lastPracticedAt: null })).toBe(
      'Not practiced yet',
    );
  });

  it('uses once / twice / N times and appends the last score', () => {
    expect(readinessNote({ sessions: 1, lastContentScore: 64, lastPracticedAt: 'x' })).toBe(
      'Practiced once, last score 64',
    );
    expect(readinessNote({ sessions: 2, lastContentScore: 72, lastPracticedAt: 'x' })).toBe(
      'Practiced twice, last score 72',
    );
    expect(readinessNote({ sessions: 3, lastContentScore: 80, lastPracticedAt: 'x' })).toBe(
      'Practiced 3 times, last score 80',
    );
  });

  it('omits the score clause when the practice was never scored', () => {
    expect(readinessNote({ sessions: 1, lastContentScore: null, lastPracticedAt: 'x' })).toBe(
      'Practiced once',
    );
  });
});

describe('orderColumn', () => {
  const today = '2026-11-24';
  const ids = (cards: ApplicationCard[]) => cards.map((c) => c.id);

  it('puts due and overdue follow-ups first, soonest first', () => {
    const cards = [
      card({ id: 'recent', stageEnteredAt: '2026-11-23T10:00:00Z' }),
      card({ id: 'due-today', nextActionDate: '2026-11-24' }),
      card({ id: 'overdue', nextActionDate: '2026-11-20' }),
      card({ id: 'later', nextActionDate: '2026-12-01', stageEnteredAt: '2026-11-01T10:00:00Z' }),
    ];
    expect(ids(orderColumn(cards, today))).toEqual(['overdue', 'due-today', 'recent', 'later']);
  });

  it('then the most recently moved, with unrecorded moves last in their incoming order', () => {
    const cards = [
      card({ id: 'old-1' }),
      card({ id: 'moved-early', stageEnteredAt: '2026-11-01T10:00:00Z' }),
      card({ id: 'old-2' }),
      card({ id: 'moved-late', stageEnteredAt: '2026-11-20T10:00:00Z' }),
    ];
    expect(ids(orderColumn(cards, today))).toEqual(['moved-late', 'moved-early', 'old-1', 'old-2']);
  });

  it('ignores follow-up dates on closed cards', () => {
    const cards = [
      card({ id: 'a', stage: 'closed', stageEnteredAt: '2026-11-22T10:00:00Z' }),
      card({ id: 'b', stage: 'closed', nextActionDate: '2026-11-01', stageEnteredAt: '2026-11-02T10:00:00Z' }),
    ];
    expect(ids(orderColumn(cards, today))).toEqual(['a', 'b']);
  });
});
