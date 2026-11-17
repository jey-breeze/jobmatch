import { describe, expect, it } from 'vitest';
import { mapAuthError } from '../errors';

describe('mapAuthError', () => {
  it('names an undeliverable address instead of blaming the server', () => {
    const byCode = mapAuthError({ status: 400, code: 'email_address_invalid', message: 'anything' });
    expect(byCode.code).toBe('invalid_email');
    expect(byCode.message).toMatch(/can't send mail/);

    const byMessage = mapAuthError({ status: 400, message: 'Email address "a@test.com" is invalid' });
    expect(byMessage.code).toBe('invalid_email');
  });

  it('keeps the malformed-address message', () => {
    expect(mapAuthError({ message: 'Unable to validate email address: invalid format' }).code).toBe('invalid_email');
  });

  it('still falls back to the generic message for the unknown', () => {
    expect(mapAuthError({ status: 500, message: 'database error' }).code).toBe('generic');
    expect(mapAuthError(null).code).toBe('generic');
  });
});
