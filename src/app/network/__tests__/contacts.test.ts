import { describe, expect, it } from 'vitest';
import { parseContactInput } from '../contacts';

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
      notes: 'met at the meetup',
    });
    expect(error).toBeNull();
    expect(values).toEqual({
      name: 'Maya Rodriguez',
      company: 'Ramp',
      role: null,
      email: null,
      linkedin: null,
      notes: 'met at the meetup',
    });
  });

  it('rejects a malformed email but accepts a valid one', () => {
    expect(parseContactInput({ name: 'A', email: 'not-an-email' }).error).toMatch(/email/i);
    expect(parseContactInput({ name: 'A', email: ' m@acme.com ' }).values?.email).toBe('m@acme.com');
  });
});
