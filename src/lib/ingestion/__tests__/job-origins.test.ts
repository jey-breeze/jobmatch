import { describe, expect, it } from 'vitest';
import { JOB_ORIGINS, JOB_SOURCE_TYPES, isJobSourceType } from '@/lib/types';
import { ADAPTERS } from '../registry';

describe('job origins vs runnable source types', () => {
  it('origins are every feed type plus extension', () => {
    expect(JOB_ORIGINS).toEqual([...JOB_SOURCE_TYPES, 'extension']);
  });

  it('extension is an origin but not a runnable feed', () => {
    expect(isJobSourceType('extension')).toBe(false);
    expect(Object.keys(ADAPTERS)).not.toContain('extension');
  });

  it('every runnable feed type has an adapter', () => {
    for (const type of JOB_SOURCE_TYPES) {
      expect(isJobSourceType(type)).toBe(true);
      expect(ADAPTERS[type]).toBeDefined();
    }
  });
});
