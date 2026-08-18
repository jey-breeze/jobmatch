import type { DiscoveredSlug } from './discover';

/**
 * Curated, API-verified company slugs to seed directly (bypasses Common
 * Crawl). Useful for platforms like Lever that Common Crawl can never
 * discover (see the comment above ATS_HOSTS in ./discover) as well as any
 * other known-good boards worth adding by hand.
 *
 * These 14 were verified live against api.lever.co (INGESTION-BUILD-SPEC
 * §5, Lever removal from discovery). More can be appended over time — any
 * discoverable platform (greenhouse/lever/ashby) is fine here, not just
 * lever.
 */
export const SEED_COMPANIES: DiscoveredSlug[] = [
  { platform: 'lever', slug: 'palantir' },
  { platform: 'lever', slug: 'plaid' },
  { platform: 'lever', slug: 'kraken' },
  { platform: 'lever', slug: 'saronic' },
  { platform: 'lever', slug: 'wealthsimple' },
  { platform: 'lever', slug: 'gopuff' },
  { platform: 'lever', slug: 'shieldai' },
  { platform: 'lever', slug: 'gohighlevel' },
  { platform: 'lever', slug: 'mistral' },
  { platform: 'lever', slug: 'alloy' },
  { platform: 'lever', slug: 'secureframe' },
  { platform: 'lever', slug: 'neon' },
  { platform: 'lever', slug: 'labelbox' },
  { platform: 'lever', slug: 'superannotate' },
];
