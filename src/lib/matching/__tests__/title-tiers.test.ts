import { describe, expect, it } from 'vitest';
import { fieldWords, stem, titleTiers, titleWords } from '../title-tiers';

describe('stem', () => {
  it('drops a plural s so the word also finds its other forms', () => {
    expect(stem('operations')).toBe('operation');
    expect(stem('services')).toBe('service');
  });

  it('keeps double-s words whole', () => {
    expect(stem('success')).toBe('success');
    expect(stem('business')).toBe('business');
  });

  it('cuts -ment so "management" also finds "Manager"', () => {
    expect(stem('management')).toBe('manage');
  });

  it('never cuts a word below three letters', () => {
    expect(stem('ops')).toBe('ops');
    expect(stem('us')).toBe('us');
  });
});

describe('titleWords and fieldWords', () => {
  it('drops level words, stop words and dates', () => {
    expect(titleWords('Senior Director of Customer Success II')).toEqual(['director', 'customer', 'success']);
    expect(titleWords('Project Manager 12/2014 – 08/2016')).toEqual(['project', 'manager']);
  });

  it('keeps only the words that say what the work is', () => {
    expect(fieldWords('Customer Success Manager')).toEqual(['customer', 'success']);
    expect(fieldWords('Social Work Intern')).toEqual(['social', 'work']);
    expect(fieldWords('Operations Coordinator')).toEqual(['operation']);
  });

  it('reduces every word to letters and digits', () => {
    expect(titleWords("100% Remote_Manager, R&D (it's) -- x')")).toEqual(['manager', 'r', 'd', 'it', 's', 'x']);
  });
});

describe('titleTiers', () => {
  it('never searches "customer" alone for a customer success title', () => {
    const plan = titleTiers(['Customer Success Manager']);
    expect(plan.tiers).toEqual([
      { name: 'all-words', groups: ['customer success manager'] },
      { name: 'field-pairs', groups: ['customer success'] },
    ]);
    const groups = plan.tiers.flatMap((t) => t.groups);
    expect(groups).not.toContain('customer');
    expect(plan.rankWords).toEqual(['customer', 'success']);
  });

  it('widens titles no job uses word for word', () => {
    const plan = titleTiers([
      'Real Estate Associate',
      'Property Management Associate',
      'Commercial Real Estate Manager',
      'Operations Coordinator',
    ]);
    expect(plan.tiers).toEqual([
      {
        name: 'all-words',
        groups: ['real estate', 'property manage', 'commercial real estate manager', 'operation coordinator'],
      },
      // "real estate" and "property manage" were already searched in tier 2.
      { name: 'field-pairs', groups: ['commercial real'] },
      { name: 'single-field', groups: ['operation'] },
    ]);
    expect(plan.rankWords).toEqual(['real', 'estate', 'property', 'manage', 'commercial', 'operation']);
  });

  it('gives a one-word title only the single-word tier', () => {
    expect(titleTiers(['Marketing']).tiers).toEqual([{ name: 'single-field', groups: ['marketing'] }]);
  });

  it('skips groups the title index cannot narrow', () => {
    // "AI" alone is too short to search on, so it is never a group of its own.
    expect(titleTiers(['AI']).tiers).toEqual([]);
    // With a longer word beside it, the group stands, and its pair repeats
    // tier 2, so it is searched once.
    expect(titleTiers(['AI Researcher']).tiers).toEqual([{ name: 'all-words', groups: ['ai researcher'] }]);
  });

  it('returns nothing to search for no titles', () => {
    expect(titleTiers([])).toEqual({ tiers: [], rankWords: [] });
  });

  it('caps each tier so a long list cannot build an enormous query', () => {
    const titles = Array.from({ length: 100 }, (_, i) => `Field${i}a Field${i}b`);
    for (const tier of titleTiers(titles).tiers) expect(tier.groups.length).toBeLessThanOrEqual(40);
  });
});
