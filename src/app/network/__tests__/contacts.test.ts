import { describe, expect, it } from 'vitest';
import { formatFollowUp, parseContactInput, withNewContacts } from '../contacts';

describe('parseContactInput', () => {
  it('requires a name', () => {
    expect(parseContactInput({ name: '   ' }).error).toBe('Name is required.');
    expect(parseContactInput({}).values).toBeNull();
  });

  it('trims fields and nulls out the empty ones', () => {
    const { values, error } = parseContactInput({
      name: '  Maya Rodriguez  ',
      company: ' Ramp ',
      role: '',
      email: '',
      linkedin: '  ',
      status: 'Follow up needed',
      goal: '  Request Referral ',
      notes: 'met at the meetup',
    });
    expect(error).toBeNull();
    expect(values).toEqual({
      name: 'Maya Rodriguez',
      company: 'Ramp',
      role: null,
      email: null,
      linkedin: null,
      status: 'Follow up needed',
      goal: 'Request Referral',
      follow_up_date: null,
      notes: 'met at the meetup',
    });
  });

  it('rejects a malformed email but accepts a valid one', () => {
    expect(parseContactInput({ name: 'A', email: 'not-an-email' }).error).toMatch(/email/i);
    expect(parseContactInput({ name: 'A', email: ' m@acme.com ' }).values?.email).toBe('m@acme.com');
  });

  it('keeps a valid follow-up date and nulls a malformed one', () => {
    expect(parseContactInput({ name: 'A', follow_up_date: '2026-08-24' }).values?.follow_up_date).toBe(
      '2026-08-24',
    );
    expect(parseContactInput({ name: 'A', follow_up_date: 'soon' }).values?.follow_up_date).toBeNull();
  });

  it('accepts a free-text status or goal, not just the presets', () => {
    const { values } = parseContactInput({ name: 'A', status: 'Ghosted me', goal: 'Coffee chat' });
    expect(values?.status).toBe('Ghosted me');
    expect(values?.goal).toBe('Coffee chat');
  });
});

describe('formatFollowUp', () => {
  const today = '2026-08-19';
  it('labels past, present, and future dates', () => {
    expect(formatFollowUp('2026-08-18', today)).toBe('overdue');
    expect(formatFollowUp('2026-08-19', today)).toBe('due today');
    expect(formatFollowUp('2026-08-24', today)).toBe('Aug 24');
  });
});

describe('withNewContacts', () => {
  const row = (id: string, note = '') => ({ contact: { id }, note });

  it('puts contacts the server added ahead of the local list, newest first', () => {
    const local = [row('b'), row('c')];
    expect(withNewContacts(local, [row('a'), row('b'), row('c')]).map((r) => r.contact.id)).toEqual(['a', 'b', 'c']);
  });

  it('keeps the local state of rows already here', () => {
    const local = [row('b', 'optimistic edit')];
    const merged = withNewContacts(local, [row('a'), row('b', 'server copy')]);
    expect(merged.find((r) => r.contact.id === 'b')?.note).toBe('optimistic edit');
  });

  it('returns the same list when nothing is new, so React can skip the update', () => {
    const local = [row('a'), row('b')];
    expect(withNewContacts(local, [row('a')])).toBe(local);
  });
});
