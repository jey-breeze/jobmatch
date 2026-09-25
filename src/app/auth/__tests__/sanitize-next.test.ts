import { describe, expect, it } from 'vitest';
import { sanitizeNext } from '../resolve-redirect';

describe('sanitizeNext', () => {
  it('keeps a same-site path, query string included', () => {
    expect(sanitizeNext('/feed')).toBe('/feed');
    expect(sanitizeNext('/feed?job=bf67389b-530f-412c-946a-d4380e0a5eac')).toBe(
      '/feed?job=bf67389b-530f-412c-946a-d4380e0a5eac',
    );
  });

  it('refuses anything that could leave the site', () => {
    expect(sanitizeNext('https://evil.example')).toBeNull();
    expect(sanitizeNext('//evil.example')).toBeNull();
    expect(sanitizeNext('/\\evil.example')).toBeNull();
    expect(sanitizeNext('feed')).toBeNull();
  });

  it('is null when there is nothing to go back to', () => {
    expect(sanitizeNext(null)).toBeNull();
    expect(sanitizeNext(undefined)).toBeNull();
    expect(sanitizeNext('')).toBeNull();
  });
});
