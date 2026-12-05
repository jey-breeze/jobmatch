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

  it('refuses paths that browsers resolve to another site', () => {
    // Browsers strip tabs and newlines, which turns these into //evil.example.
    expect(sanitizeNext('/\t/evil.example')).toBeNull();
    expect(sanitizeNext('/\n/evil.example')).toBeNull();
    expect(sanitizeNext('/\r\n/evil.example')).toBeNull();
    expect(sanitizeNext('/\t\\evil.example')).toBeNull();
  });

  it('keeps encoded slashes as a path on this site', () => {
    expect(sanitizeNext('/%2F%2Fevil.example')).toBe('/%2F%2Fevil.example');
  });

  it('returns the normalized path, hash included', () => {
    expect(sanitizeNext('/feed#job')).toBe('/feed#job');
    expect(sanitizeNext('/studio/../feed')).toBe('/feed');
  });

  it('is null when there is nothing to go back to', () => {
    expect(sanitizeNext(null)).toBeNull();
    expect(sanitizeNext(undefined)).toBeNull();
    expect(sanitizeNext('')).toBeNull();
  });
});
