import { describe, expect, it } from 'vitest';
import { activeFilterNames, DEFAULT_FEED_QUERY, feedHref, parseFeedQuery, type FeedQuery } from '../query';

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
  const base: FeedQuery = { ...DEFAULT_FEED_QUERY, tab: 'saved', q: 'eng', page: 4 };

  it('paging preserves the other query params', () => {
    expect(feedHref(base, { page: 5 })).toBe('/feed?tab=saved&q=eng&page=5');
  });

  it('omits page=1 from the URL', () => {
    expect(feedHref(base, { page: 1 })).toBe('/feed?tab=saved&q=eng');
  });

  it('resets to page 1 when any non-page filter changes', () => {
    // Changing the tab from page 4 must not keep the user on page 4 of a
    // different, possibly-shorter result set.
    expect(feedHref(base, { tab: 'applied' })).toBe('/feed?tab=applied&q=eng');
    expect(feedHref(base, { q: 'design' })).toBe('/feed?tab=saved&q=design');
  });

  it('clear-filters resets page too', () => {
    expect(
      feedHref(base, { q: '', minScore: 0, remote: '', source: '', country: '' }),
    ).toBe('/feed?tab=saved');
  });

  it('keeps the every location switch, and drops it when off', () => {
    expect(parseFeedQuery({ where: 'all' }).where).toBe('all');
    expect(parseFeedQuery({ where: 'nonsense' }).where).toBe('mine');
    expect(parseFeedQuery({}).where).toBe('mine');
    expect(feedHref(base, { where: 'all' })).toBe('/feed?tab=saved&q=eng&where=all');
    expect(feedHref({ ...base, where: 'all' }, { where: 'mine' })).toBe('/feed?tab=saved&q=eng');
  });
});

describe('the dream companies filter', () => {
  it('reads ?dream=1 and writes it back, and is off otherwise', () => {
    expect(parseFeedQuery({ dream: '1' }).dream).toBe(true);
    expect(parseFeedQuery({ dream: 'yes' }).dream).toBe(false);
    expect(parseFeedQuery({}).dream).toBe(false);
    expect(feedHref(DEFAULT_FEED_QUERY, { dream: true })).toBe('/feed?dream=1');
    expect(feedHref({ ...DEFAULT_FEED_QUERY, dream: true }, { dream: false })).toBe('/feed');
  });

  it('counts as an active filter', () => {
    expect(activeFilterNames({ ...DEFAULT_FEED_QUERY, dream: true })).toEqual(['dream']);
  });
});

describe('the Posted and Field filters in the URL', () => {
  it('reads and writes them, dropping unknown values', () => {
    const query = parseFeedQuery({ posted: '7', field: 'sales,nonsense,marketing,sales' });
    expect(query.posted).toBe('7');
    // Known fields, once each, in the order picked.
    expect(query.field).toEqual(['sales', 'marketing']);
    expect(feedHref(query, {})).toBe('/feed?posted=7&field=sales%2Cmarketing');
    expect(parseFeedQuery({ posted: '5' }).posted).toBe('');
  });
  it('count as active filters', () => {
    expect(activeFilterNames(parseFeedQuery({ posted: '3', field: 'design' }))).toEqual(['posted', 'field']);
  });
});
