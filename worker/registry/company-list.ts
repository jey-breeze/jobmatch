/**
 * Turns a curated company list (name, domain, country, industry) into ATS
 * probe candidates, sharing the exact same validate/classify/insert path as
 * discovery via processCandidates() (worker/registry/candidates.ts). No
 * parallel pipeline — see SEED_COMPANIES in ./seeds.ts for the precedent this
 * follows at small scale.
 *
 * Pure logic — unit tested. No network, no Supabase.
 */

import type { DiscoveredSlug } from './discover';
import type { DiscoverablePlatform } from './discover';

export interface CuratedCompany {
  name: string;
  domain: string | null;
  country: string;
  industry: string;
}

const DISCOVERABLE_PLATFORMS: DiscoverablePlatform[] = ['greenhouse', 'lever', 'ashby'];

const LEGAL_SUFFIXES = [
  'incorporated', 'corporation', 'company', 'holdings', 'holding',
  'technologies', 'technology', 'group', 'ventures', 'labs', 'inc', 'llc',
  'corp', 'co', 'ltd', 'plc', 'llp',
];

/**
 * Slug guess from a company name: lowercase, strip a trailing legal suffix
 * word, drop everything that isn't [a-z0-9], collapse to one token. Mirrors
 * the slug shape ATS boards actually use (see extractSlug/sanitizeSlug in
 * ./discover.ts — same alphabet).
 */
export function nameToSlug(name: string): string | null {
  let words = name
    .toLowerCase()
    .replace(/&/g, 'and')
    .split(/[^a-z0-9]+/)
    .filter(Boolean);

  while (words.length > 1 && LEGAL_SUFFIXES.includes(words[words.length - 1])) {
    words = words.slice(0, -1);
  }

  const slug = words.join('');
  return slug.length > 0 ? slug : null;
}

/**
 * Slug guess from a domain: strip protocol/www, take the registrable label
 * before the TLD (e.g. "getmindfulhealth.com" -> "getmindfulhealth"),
 * sanitized to the same alphabet as nameToSlug.
 */
export function domainToSlug(domain: string | null): string | null {
  if (!domain) return null;
  const host = domain
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .split('/')[0];
  const label = host.split('.')[0];
  const slug = label.replace(/[^a-z0-9]/g, '');
  return slug.length > 0 ? slug : null;
}

/** Distinct slug guesses for a company, domain-derived first (higher confidence). */
export function candidateSlugsFor(company: CuratedCompany): string[] {
  const fromDomain = domainToSlug(company.domain);
  const fromName = nameToSlug(company.name);
  const slugs = [fromDomain, fromName].filter((s): s is string => s !== null);
  return Array.from(new Set(slugs));
}

/**
 * Cross every candidate slug with every discoverable ATS platform. This is
 * the expensive step (3x requests per slug guess) — processCandidates
 * validates each one for real, there's no way to know the platform without
 * probing it.
 */
export function toDiscoveredSlugs(companies: CuratedCompany[]): DiscoveredSlug[] {
  const seen = new Set<string>();
  const out: DiscoveredSlug[] = [];
  for (const company of companies) {
    for (const slug of candidateSlugsFor(company)) {
      for (const platform of DISCOVERABLE_PLATFORMS) {
        const key = `${platform}:${slug}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({ platform, slug });
      }
    }
  }
  return out;
}

/** Minimal CSV parser for the curated list (name, domain, country, industry).
 * Handles quoted fields with embedded commas/quotes — the shape produced by
 * the Excel export this feeds from. */
export function parseCuratedCsv(text: string): CuratedCompany[] {
  const lines = text.split(/\r?\n/).filter((l) => l.length > 0);
  if (lines.length === 0) return [];

  function parseLine(line: string): string[] {
    const fields: string[] = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (inQuotes) {
        if (ch === '"' && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else if (ch === '"') {
          inQuotes = false;
        } else {
          cur += ch;
        }
      } else if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        fields.push(cur);
        cur = '';
      } else {
        cur += ch;
      }
    }
    fields.push(cur);
    return fields;
  }

  const header = parseLine(lines[0]).map((h) => h.trim().toLowerCase());
  const nameIdx = header.indexOf('name');
  const domainIdx = header.indexOf('domain');
  const countryIdx = header.indexOf('country');
  const industryIdx = header.indexOf('industry');
  if (nameIdx === -1) throw new Error('parseCuratedCsv: missing "name" column');

  const out: CuratedCompany[] = [];
  for (const line of lines.slice(1)) {
    const fields = parseLine(line);
    const name = fields[nameIdx]?.trim();
    if (!name) continue;
    const domain = domainIdx >= 0 ? fields[domainIdx]?.trim() || null : null;
    out.push({
      name,
      domain: domain && domain.length > 0 ? domain : null,
      country: countryIdx >= 0 ? fields[countryIdx]?.trim() ?? '' : '',
      industry: industryIdx >= 0 ? fields[industryIdx]?.trim() ?? '' : '',
    });
  }
  return out;
}
