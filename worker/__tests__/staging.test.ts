import { describe, expect, it } from 'vitest';
import { chunk, copyTargets, parseJobCount } from '../staging';

const LIVE = 'https://zfqiaccclqtbfdupqmnn.supabase.co';
const STAGING = 'https://lkjdtlcksdbtwfsphofm.supabase.co';

describe('copyTargets', () => {
  it('returns the live source and the staging target', () => {
    const t = copyTargets({
      SUPABASE_URL: LIVE,
      SUPABASE_SERVICE_ROLE_KEY: 'live-key',
      STAGING_SUPABASE_URL: STAGING,
      STAGING_SUPABASE_SERVICE_ROLE_KEY: 'staging-key',
    });
    expect(t.source).toEqual({ url: LIVE, key: 'live-key' });
    expect(t.target).toEqual({ url: STAGING, key: 'staging-key' });
  });

  it('refuses when the staging settings are missing', () => {
    expect(() => copyTargets({ SUPABASE_URL: LIVE, SUPABASE_SERVICE_ROLE_KEY: 'live-key' })).toThrow(
      /STAGING_SUPABASE_URL/,
    );
  });

  it('refuses when staging points at the live project', () => {
    expect(() =>
      copyTargets({
        SUPABASE_URL: LIVE,
        SUPABASE_SERVICE_ROLE_KEY: 'live-key',
        STAGING_SUPABASE_URL: `${LIVE.toUpperCase()}/`,
        STAGING_SUPABASE_SERVICE_ROLE_KEY: 'staging-key',
      }),
    ).toThrow(/same project/);
  });

  it('refuses when the staging key is the live key', () => {
    expect(() =>
      copyTargets({
        SUPABASE_URL: LIVE,
        SUPABASE_SERVICE_ROLE_KEY: 'same',
        STAGING_SUPABASE_URL: STAGING,
        STAGING_SUPABASE_SERVICE_ROLE_KEY: 'same',
      }),
    ).toThrow(/live one/);
  });
});

describe('parseJobCount', () => {
  it('uses the fallback without the flag', () => {
    expect(parseJobCount([], 5000)).toBe(5000);
  });
  it('reads --jobs', () => {
    expect(parseJobCount(['--jobs', '200'], 5000)).toBe(200);
  });
  it('rejects a bad count', () => {
    expect(() => parseJobCount(['--jobs', '0'], 5000)).toThrow();
    expect(() => parseJobCount(['--jobs'], 5000)).toThrow();
  });
});

describe('chunk', () => {
  it('splits into pieces of at most the size', () => {
    expect(chunk([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    expect(chunk([], 3)).toEqual([]);
  });
});
