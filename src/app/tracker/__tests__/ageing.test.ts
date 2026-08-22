import { describe, expect, it } from 'vitest';
import {
  AGE_DANGER_DAYS,
  AGE_WARNING_DAYS,
  ageTone,
  bandFor,
  daysBetween,
  formatAge,
  stageEnteredAt,
} from '../ageing';

const TODAY = '2026-08-22';

describe('stageEnteredAt', () => {
  const events = [
    { to_stage: 'saved' as const, changed_at: '2026-08-19T22:53:38Z' },
    { to_stage: 'applied' as const, changed_at: '2026-08-18T04:04:27Z' },
  ];

  it('finds when the card entered the stage it is in now', () => {
    expect(stageEnteredAt(events, 'applied')).toBe('2026-08-18T04:04:27Z');
  });

  // The applied decision was logged before tracker seeding existed, so events
  // are not in stage order and cannot be read positionally.
  it('does not assume events are ordered by stage', () => {
    expect(stageEnteredAt(events, 'saved')).toBe('2026-08-19T22:53:38Z');
  });

  it('takes the newest when a stage was entered more than once', () => {
    const revisited = [
      ...events,
      { to_stage: 'saved' as const, changed_at: '2026-08-21T10:00:00Z' },
    ];
    expect(stageEnteredAt(revisited, 'saved')).toBe('2026-08-21T10:00:00Z');
  });

  // Cards that moved before the log existed. Null is a real answer here, and
  // the UI must show no age rather than substituting the card's creation date.
  it('returns null when nothing records the current stage', () => {
    expect(stageEnteredAt(events, 'interview')).toBeNull();
    expect(stageEnteredAt([], 'saved')).toBeNull();
  });
});

describe('daysBetween', () => {
  it('counts calendar days, not 24-hour blocks', () => {
    // Moved at 23:00 last night; this morning that is a day ago, not zero.
    expect(daysBetween('2026-08-21T23:00:00Z', TODAY)).toBe(1);
  });

  it('is stable regardless of the time of day the event happened', () => {
    expect(daysBetween('2026-08-18T00:30:00Z', TODAY)).toBe(4);
    expect(daysBetween('2026-08-18T23:30:00Z', TODAY)).toBe(4);
  });

  it('never goes negative for a future timestamp', () => {
    expect(daysBetween('2026-09-01T00:00:00Z', TODAY)).toBe(0);
  });

  it('survives an unparseable timestamp', () => {
    expect(daysBetween('not a date', TODAY)).toBe(0);
  });
});

describe('ageTone', () => {
  it('escalates on the documented thresholds', () => {
    expect(ageTone(0)).toBe('neutral');
    expect(ageTone(AGE_WARNING_DAYS - 1)).toBe('neutral');
    expect(ageTone(AGE_WARNING_DAYS)).toBe('warning');
    expect(ageTone(AGE_DANGER_DAYS - 1)).toBe('warning');
    expect(ageTone(AGE_DANGER_DAYS)).toBe('danger');
  });

  it('formats short and fixed-width', () => {
    expect(formatAge(2)).toBe('2d');
    expect(formatAge(16)).toBe('16d');
  });
});

describe('bandFor', () => {
  const base = { nextActionNote: 'Follow up with recruiter', nextActionDate: '2026-08-25', today: TODAY };

  it('reads a future action as scheduled, with a short date', () => {
    const band = bandFor({ ...base, stage: 'applied' });
    expect(band.state).toBe('scheduled');
    expect(band.text).toBe('Follow up with recruiter Aug 25');
  });

  it('prefers today and tomorrow over a date', () => {
    expect(bandFor({ ...base, stage: 'applied', nextActionDate: TODAY }).text).toContain('today');
    expect(bandFor({ ...base, stage: 'applied', nextActionDate: '2026-08-23' }).text).toContain(
      'tomorrow',
    );
  });

  it('generates the overdue wording rather than storing it', () => {
    const band = bandFor({ ...base, stage: 'applied', nextActionDate: '2026-08-16' });
    expect(band.state).toBe('overdue');
    expect(band.overdueBy).toBe(6);
    expect(band.text).toBe('Follow up with recruiter — 6d overdue');
  });

  it('treats a closed role as needing nothing, whatever is still written on it', () => {
    const band = bandFor({ ...base, stage: 'closed', nextActionDate: '2026-08-01' });
    expect(band.state).toBe('none');
    expect(band.text).toBe('No action needed');
  });

  it('says so plainly when no action is set', () => {
    expect(bandFor({ ...base, stage: 'saved', nextActionNote: null }).state).toBe('scheduled');
    expect(bandFor({ ...base, stage: 'saved', nextActionNote: null }).text).toBe(
      'No next action set',
    );
    expect(bandFor({ ...base, stage: 'saved', nextActionDate: null }).text).toBe(
      'No next action set',
    );
  });

  // `confirmed` needs a booked, acknowledged event. Nothing in the schema can
  // distinguish that from `scheduled`, so it is never produced.
  it('never claims confirmed, because nothing can back it', () => {
    for (const stage of ['saved', 'applied', 'interview', 'offer'] as const) {
      expect(bandFor({ ...base, stage }).state).not.toBe('confirmed');
    }
  });
});
