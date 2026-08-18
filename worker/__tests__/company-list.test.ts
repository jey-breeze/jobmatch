import { describe, expect, it } from 'vitest';
import {
  nameToSlug,
  domainToSlug,
  candidateSlugsFor,
  toDiscoveredSlugs,
  parseCuratedCsv,
} from '../registry/company-list';

describe('nameToSlug', () => {
  it('lowercases and strips punctuation/spacing', () => {
    expect(nameToSlug('Stripe')).toBe('stripe');
    expect(nameToSlug('The Farmer’s Dog')).toBe('thefarmersdog');
    expect(nameToSlug('P&G')).toBe('pandg');
  });

  it('strips a single trailing legal suffix word', () => {
    expect(nameToSlug('Acme Inc')).toBe('acme');
    expect(nameToSlug('Acme Technologies')).toBe('acme');
    expect(nameToSlug('Acme Holdings LLC')).toBe('acme');
  });

  it('does not strip a suffix word that is the whole name', () => {
    expect(nameToSlug('Group')).toBe('group');
  });

  it('returns null for a name with no alphanumerics', () => {
    expect(nameToSlug('---')).toBeNull();
  });
});

describe('domainToSlug', () => {
  it('strips protocol and www, keeps the label before the TLD', () => {
    expect(domainToSlug('https://www.stripe.com')).toBe('stripe');
    expect(domainToSlug('getmindfulhealth.com')).toBe('getmindfulhealth');
  });

  it('drops path segments', () => {
    expect(domainToSlug('https://stripe.com/careers')).toBe('stripe');
  });

  it('returns null for empty/missing input', () => {
    expect(domainToSlug(null)).toBeNull();
    expect(domainToSlug('')).toBeNull();
  });
});

describe('candidateSlugsFor', () => {
  it('dedupes when the domain and name guess agree', () => {
    const slugs = candidateSlugsFor({
      name: 'Stripe',
      domain: 'stripe.com',
      country: 'United States',
      industry: '',
    });
    expect(slugs).toEqual(['stripe']);
  });

  it('returns both guesses when they differ', () => {
    const slugs = candidateSlugsFor({
      name: 'Anchorage Digital',
      domain: 'anchorage.com',
      country: 'United States',
      industry: 'Financial Services',
    });
    expect(slugs).toEqual(['anchorage', 'anchoragedigital']);
  });

  it('falls back to name only when domain is absent', () => {
    const slugs = candidateSlugsFor({
      name: 'Databricks',
      domain: null,
      country: 'United States',
      industry: '',
    });
    expect(slugs).toEqual(['databricks']);
  });
});

describe('toDiscoveredSlugs', () => {
  it('crosses every candidate slug with every discoverable platform, deduped', () => {
    const out = toDiscoveredSlugs([
      { name: 'Stripe', domain: 'stripe.com', country: 'United States', industry: '' },
    ]);
    expect(out).toHaveLength(3);
    expect(out).toEqual(
      expect.arrayContaining([
        { platform: 'greenhouse', slug: 'stripe' },
        { platform: 'lever', slug: 'stripe' },
        { platform: 'ashby', slug: 'stripe' },
      ]),
    );
  });
});

describe('parseCuratedCsv', () => {
  it('parses name, domain, country, industry columns', () => {
    const csv = 'name,domain,country,industry\nStripe,stripe.com,United States,Fintech\n';
    const rows = parseCuratedCsv(csv);
    expect(rows).toEqual([
      { name: 'Stripe', domain: 'stripe.com', country: 'United States', industry: 'Fintech' },
    ]);
  });

  it('treats an empty domain field as null', () => {
    const csv = 'name,domain,country,industry\nAcme,,United States,\n';
    const rows = parseCuratedCsv(csv);
    expect(rows[0].domain).toBeNull();
  });

  it('handles quoted fields with embedded commas', () => {
    const csv = 'name,domain,country,industry\n"Smith, Jones & Co",,United States,"Legal, Consulting"\n';
    const rows = parseCuratedCsv(csv);
    expect(rows[0].name).toBe('Smith, Jones & Co');
    expect(rows[0].industry).toBe('Legal, Consulting');
  });

  it('skips rows with no name', () => {
    const csv = 'name,domain,country,industry\n,stripe.com,United States,\nAcme,,,\n';
    const rows = parseCuratedCsv(csv);
    expect(rows).toHaveLength(1);
    expect(rows[0].name).toBe('Acme');
  });

  it('throws when the name column is missing', () => {
    const csv = 'domain,country\nstripe.com,United States\n';
    expect(() => parseCuratedCsv(csv)).toThrow(/missing "name"/);
  });
});
