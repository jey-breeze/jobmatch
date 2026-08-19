import { describe, expect, it } from 'vitest';
import { DEFAULT_FEED_QUERY, feedHref, parseFeedQuery, type FeedQuery } from '../query';

describe('parseFeedQuery — page', () => {
  it('defaults to page 1 when absent or invalid', () => {
    expect(parseFeedQuery({}).page).toBe(1);
    expect(parseFeedQuery({ page: 'abc' }).page).toBe(1);
    expect(parseFeedQuery({ page: '0' }).page).toBe(1);
    expect(parseFeedQuery({ page: '-4' }).page).toBe(1);
  });

  it('reads a valid page number', () => {
    expect(parseFeedQuery({ page: '3' }).page).toBe(3);
  });
});

describe('feedHref — paging', () => {
  const base: FeedQuery = { ...DEFAULT_FEED_QUERY, tab: 'approve', q: 'eng', page: 4 };

  it('paging preserves the other query params', () => {
    expect(feedHref(base, { page: 5 })).toBe('/feed?tab=approve&q=eng&page=5');
  });

  it('omits page=1 from the URL', () => {
    expect(feedHref(base, { page: 1 })).toBe('/feed?tab=approve&q=eng');
  });

  it('resets to page 1 when any non-page filter changes', () => {
    // Changing the tab from page 4 must not keep the user on page 4 of a
    // different, possibly-shorter result set.
    expect(feedHref(base, { tab: 'save' })).toBe('/feed?tab=save&q=eng');
    expect(feedHref(base, { q: 'design' })).toBe('/feed?tab=approve&q=design');
  });

  it('clear-filters resets page too', () => {
    expect(
      feedHref(base, { q: '', minScore: 0, remote: '', source: '', country: '' }),
    ).toBe('/feed?tab=approve');
  });
});
