import { describe, expect, it } from 'vitest';
import type { Contact, ContactInteraction } from '@/lib/types';
import {
  followUpChip,
  groupContacts,
  lastTouchLabel,
  nextFollowUpDate,
} from '../follow-up';

const TODAY = '2026-09-01';
const contact = (over: Partial<Contact>): Contact => ({
  id: over.id ?? 'c', name: over.name ?? 'X', company: null, role: null, email: null,
  linkedin: null, status: null, goal: null, follow_up_date: null, notes: null,
  ...over,
});

describe('followUpChip', () => {
  it('is overdue with a day count when the date is past', () => {
    expect(followUpChip('2026-08-29', TODAY)).toEqual({ state: 'overdue', label: 'Overdue 3d' });
  });
  it('is due today when the date is today', () => {
    expect(followUpChip(TODAY, TODAY)).toEqual({ state: 'due', label: 'Due today' });
  });
  it('shows a month-day label when upcoming', () => {
    expect(followUpChip('2026-09-02', TODAY)).toEqual({ state: 'upcoming', label: 'Sep 2' });
  });
  it('is the none state (a button, no label) when no date is set', () => {
    expect(followUpChip(null, TODAY)).toEqual({ state: 'none', label: '' });
  });
});

describe('lastTouchLabel', () => {
  const touch = (occurred_on: string): ContactInteraction => ({
    id: 't', contact_id: 'c', kind: 'Call', occurred_on, note: null,
  });
  it('reports never with no interactions', () => {
    expect(lastTouchLabel([], TODAY)).toBe('never');
  });
  it('says today for a touch logged today', () => {
    expect(lastTouchLabel([touch(TODAY)], TODAY)).toBe('last touch today');
  });
  it('counts days from the newest touch, which is the head', () => {
    expect(lastTouchLabel([touch('2026-08-20'), touch('2026-07-01')], TODAY))
      .toBe('last touch 12d ago');
  });
});

describe('groupContacts', () => {
  it('splits due (overdue + today) from everyone', () => {
    const { due, everyone } = groupContacts(
      [
        contact({ id: 'past', follow_up_date: '2026-08-25' }),
        contact({ id: 'today', follow_up_date: TODAY }),
        contact({ id: 'future', follow_up_date: '2026-09-10' }),
        contact({ id: 'none', follow_up_date: null }),
      ],
      TODAY,
    );
    expect(due.map((c) => c.id)).toEqual(['past', 'today']);
    expect(everyone.map((c) => c.id)).toEqual(['future', 'none']);
  });

  it('sorts due most-overdue first', () => {
    const { due } = groupContacts(
      [
        contact({ id: 'a', follow_up_date: '2026-08-30' }),
        contact({ id: 'b', follow_up_date: '2026-08-20' }),
      ],
      TODAY,
    );
    expect(due.map((c) => c.id)).toEqual(['b', 'a']);
  });

  it('sorts everyone soonest-first with no-date last', () => {
    const { everyone } = groupContacts(
      [
        contact({ id: 'none', follow_up_date: null }),
        contact({ id: 'late', follow_up_date: '2026-10-01' }),
        contact({ id: 'soon', follow_up_date: '2026-09-05' }),
      ],
      TODAY,
    );
    expect(everyone.map((c) => c.id)).toEqual(['soon', 'late', 'none']);
  });
});

describe('nextFollowUpDate', () => {
  it('adds the preset window to today', () => {
    expect(nextFollowUpDate('1w', TODAY)).toBe('2026-09-08');
    expect(nextFollowUpDate('2w', TODAY)).toBe('2026-09-15');
    expect(nextFollowUpDate('1m', TODAY)).toBe('2026-10-01');
  });
  it('is null for none', () => {
    expect(nextFollowUpDate('none', TODAY)).toBeNull();
  });
});
