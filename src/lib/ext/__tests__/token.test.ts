import { describe, expect, it } from 'vitest';
import { TOKEN_PREFIX, generateToken, hashToken, isTokenShaped, parseBearer } from '../token';

describe('generateToken', () => {
  it('produces a prefixed, well-formed token', () => {
    const token = generateToken();
    expect(token.startsWith(TOKEN_PREFIX)).toBe(true);
    expect(isTokenShaped(token)).toBe(true);
  });

  it('never repeats', () => {
    const tokens = new Set(Array.from({ length: 200 }, () => generateToken()));
    expect(tokens.size).toBe(200);
  });
});

describe('hashToken', () => {
  it('is deterministic, 64 hex chars, and differs from the token', () => {
    const token = generateToken();
    const hash = hashToken(token);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hashToken(token)).toBe(hash);
    expect(hash).not.toContain(token);
  });

  it('gives different tokens different hashes', () => {
    expect(hashToken(generateToken())).not.toBe(hashToken(generateToken()));
  });
});

describe('parseBearer', () => {
  const token = generateToken();

  it('extracts a well-formed token from a Bearer header', () => {
    expect(parseBearer(`Bearer ${token}`)).toBe(token);
    expect(parseBearer(`bearer   ${token}  `)).toBe(token);
  });

  it('rejects missing, non-bearer, and malformed headers', () => {
    expect(parseBearer(null)).toBeNull();
    expect(parseBearer(undefined)).toBeNull();
    expect(parseBearer('')).toBeNull();
    expect(parseBearer(`Basic ${token}`)).toBeNull();
    expect(parseBearer('Bearer')).toBeNull();
    expect(parseBearer('Bearer not-a-token')).toBeNull();
    expect(parseBearer(`Bearer ${token}extra`)).toBeNull();
    expect(parseBearer(`Bearer ${token} ${token}`)).toBeNull();
  });
});
