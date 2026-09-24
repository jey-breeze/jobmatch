import { describe, expect, it } from 'vitest';
import { GOOD_SCORE, STRONG_SCORE } from '@/components/ui';
import { FEED_TABS } from '@/app/feed/query';
import { feedPath, SCORE_BANDS, scoreBandOf, statusForChoice, type FeedStatus } from '../protocol';

describe('feedPath', () => {
  it("links to the tab that files the job's status", () => {
    const statuses: FeedStatus[] = ['pending', 'save', 'applied', 'deny'];
    for (const status of statuses) {
      const url = new URL(feedPath('abc', status), 'https://weave.example');
      expect(url.pathname).toBe('/feed');
      expect(url.searchParams.get('job')).toBe('abc');
      const tab = url.searchParams.get('tab') ?? 'inbox';
      expect(FEED_TABS.find((t) => t.key === tab)?.statuses).toContain(status);
    }
  });
});

describe('score bands', () => {
  it('match the web app', () => {
    expect(SCORE_BANDS).toEqual({ strong: STRONG_SCORE, good: GOOD_SCORE });
    expect(scoreBandOf(STRONG_SCORE)).toBe('strong');
    expect(scoreBandOf(STRONG_SCORE - 1)).toBe('good');
    expect(scoreBandOf(GOOD_SCORE - 1)).toBe('low');
  });
});

describe('statusForChoice', () => {
  it('maps tracker choices to feed statuses', () => {
    expect(statusForChoice('saved')).toBe('save');
    expect(statusForChoice('applied')).toBe('applied');
  });
});
