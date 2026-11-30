import { describe, expect, it } from 'vitest';
import { mostCommonCompany, prioritize } from '../runner';

describe('prioritize', () => {
  const boards = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }];

  it('puts dream company boards first, each group keeping its oldest-first order', () => {
    expect(prioritize(boards, new Set(['d', 'b'])).map((b) => b.id)).toEqual(['b', 'd', 'a', 'c']);
  });

  it('leaves the order alone with nothing to put first', () => {
    expect(prioritize(boards).map((b) => b.id)).toEqual(['a', 'b', 'c', 'd']);
    expect(prioritize(boards, new Set()).map((b) => b.id)).toEqual(['a', 'b', 'c', 'd']);
    expect(prioritize(boards, new Set(['zzz'])).map((b) => b.id)).toEqual(['a', 'b', 'c', 'd']);
  });
});

describe('mostCommonCompany', () => {
  it('picks the name most postings use, first seen on a tie', () => {
    expect(mostCommonCompany([{ company: 'ConsumerEdge' }, { company: 'consumeredge' }, { company: 'ConsumerEdge' }])).toBe(
      'ConsumerEdge',
    );
    expect(mostCommonCompany([{ company: 'Acme' }, { company: 'Acme Inc' }])).toBe('Acme');
    expect(mostCommonCompany([{ company: '  ' }])).toBeNull();
    expect(mostCommonCompany([])).toBeNull();
  });
});
