/**
 * Agency filtering (INGESTION-BUILD-SPEC §4).
 *
 * Auto-*allow* the normal long tail, auto-*block* known staffing agencies, and
 * *queue* the suspicious middle for human review. This is also the storage
 * valve: `pending` companies are not ingested until an admin approves them.
 *
 * Pure logic — no I/O. The worker/discovery path loads the block list and calls
 * `classifyCompany`, then persists the resulting `review_status`.
 */

import type { Database } from '@/lib/db';

export type ReviewStatus = Database['public']['Enums']['company_review_status'];

export type BlockListEntry = Pick<
  Database['public']['Tables']['agency_block_list']['Row'],
  'name_normalized' | 'ats_slug' | 'domain'
>;

/** Normalizes a name/slug the same way the seed + block list are stored: lower, alnum only. */
export function normalizeCompanyName(value: string | null | undefined): string {
  return (value ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '');
}

export interface CandidateCompany {
  name: string;
  ats_slug?: string | null;
  domain?: string | null;
  /** Open-role count, when known — feeds the incoherence signal. */
  openRoleCount?: number | null;
  /**
   * Distinct top-level job categories/functions across the open roles, when
   * known (e.g. engineering, sales, nursing, warehouse). High count = many
   * unrelated functions, the agency tell.
   */
  categoryCount?: number | null;
  /** Any text to scan for recruiter keywords — description, tagline, etc. */
  text?: string | null;
}

// Recruiter/staffing keywords in a company name or description (§4c).
const RECRUITER_KEYWORDS: RegExp[] = [
  /\bstaffing\b/i,
  /\brecruiting\b/i,
  /\brecruiter(s)?\b/i,
  /\btalent\s+(?:solutions|acquisition|partners|group|agency)\b/i,
  /\bour\s+client\b/i,
  /\bconfidential\s+client\b/i,
  /\bconsulting\s+(?:services|group)\b/i,
  /\bplacement\s+(?:services|agency|firm)\b/i,
];

// Incoherence signal (§4c): a high open-role count is only suspicious when it
// ALSO spans many unrelated functions — big legit employers post hundreds of
// roles too, but coherently.
const INCOHERENCE_MIN_ROLES = 150;
const INCOHERENCE_MIN_CATEGORIES = 4;

export interface BlockMatch {
  blocked: boolean;
  matchedOn?: 'name' | 'slug' | 'domain';
}

/** Is this company on the block list, by normalized name, ATS slug, or domain? */
export function matchesBlockList(
  company: CandidateCompany,
  blockList: readonly BlockListEntry[],
): BlockMatch {
  const name = normalizeCompanyName(company.name);
  const slug = company.ats_slug?.toLowerCase().trim() || null;
  const domain = company.domain?.toLowerCase().trim() || null;

  for (const entry of blockList) {
    if (entry.name_normalized && entry.name_normalized === name) {
      return { blocked: true, matchedOn: 'name' };
    }
    if (slug && entry.ats_slug && entry.ats_slug.toLowerCase() === slug) {
      return { blocked: true, matchedOn: 'slug' };
    }
    if (domain && entry.domain && entry.domain.toLowerCase() === domain) {
      return { blocked: true, matchedOn: 'domain' };
    }
  }
  return { blocked: false };
}

export interface SuspicionResult {
  suspicious: boolean;
  reasons: string[];
}

/** Recruiter keywords, or the high-volume-and-incoherent signal (§4c). */
export function suspicionSignals(company: CandidateCompany): SuspicionResult {
  const reasons: string[] = [];

  const haystack = `${company.name} ${company.text ?? ''}`;
  if (RECRUITER_KEYWORDS.some((re) => re.test(haystack))) {
    reasons.push('recruiter-keyword');
  }

  const roles = company.openRoleCount ?? 0;
  const categories = company.categoryCount ?? 0;
  if (roles > INCOHERENCE_MIN_ROLES && categories > INCOHERENCE_MIN_CATEGORIES) {
    reasons.push(`incoherent-volume(${roles} roles / ${categories} categories)`);
  }

  return { suspicious: reasons.length > 0, reasons };
}

export interface Classification {
  status: ReviewStatus;
  reasons: string[];
}

/**
 * The gate (§4c), applied at discovery/resolve time before a company's jobs are
 * ingested:
 *   - on the block list             -> blocked (never ingested)
 *   - trips a suspicion signal       -> pending (queued for human review)
 *   - otherwise                      -> allowed (ingested)
 *
 * Day-one default is auto-allow, so a first large discovery run only surfaces
 * the genuinely suspicious companies rather than dumping thousands into the queue.
 */
export function classifyCompany(
  company: CandidateCompany,
  blockList: readonly BlockListEntry[],
): Classification {
  const block = matchesBlockList(company, blockList);
  if (block.blocked) {
    return { status: 'blocked', reasons: [`block-list:${block.matchedOn}`] };
  }

  const suspicion = suspicionSignals(company);
  if (suspicion.suspicious) {
    return { status: 'pending', reasons: suspicion.reasons };
  }

  return { status: 'allowed', reasons: [] };
}
