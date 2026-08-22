/**
 * Parsing an already-resolved company list.
 *
 * The curated list in ./company-list.ts is the INPUT to slug resolution: a
 * name, maybe a domain, and a guess to probe. This is the OUTPUT — a list
 * where the platform and slug are already known and confirmed. The two must
 * not be confused, because running an output list through the input pipeline
 * throws away the resolved columns and re-derives them from the name, which
 * loses every slug the name guesser can't reproduce (`abby-care` becomes
 * `abbycare`) and skips every slug the database has already written off.
 *
 * Pure logic — unit tested. No network, no Supabase.
 */

import type { DiscoverablePlatform } from './discover';

/** The platforms with adapters. Anything else can't be promoted to a source. */
const SUPPORTED: readonly string[] = ['greenhouse', 'lever', 'ashby'];

export interface ResolvedCompany {
  /** Display name — what the job source and feed will show. */
  name: string;
  nameNormalized: string;
  platform: DiscoverablePlatform;
  slug: string;
  /** Open roles at the time the list was built, when the list recorded one. */
  openRoleCount: number | null;
  /** 1-based row number in the source file, for error messages. */
  row: number;
}

export interface ParseResult {
  companies: ResolvedCompany[];
  /** Rows that could not be used, with the reason. Never silently dropped. */
  rejected: Array<{ row: number; reason: string }>;
}

export function parseCsvLine(line: string): string[] {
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

/**
 * Normalization must match `normalizeCompanyName` in the agency gate, because
 * the block list is matched on it. Duplicated deliberately rather than
 * imported: this module stays free of app imports so it can be unit tested
 * without pulling the ingestion tree in. The test asserts they agree.
 */
export function normalizeName(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '');
}

/**
 * Reads a resolved list. Required columns: `ats_platform`, `ats_slug`, and a
 * name. `suggested_display_name` wins over `name` when present — the latter
 * is often the slug itself, and a source called "abby-care (ashby)" reads
 * worse than "Abby Care (ashby)" everywhere it appears.
 *
 * A row missing a required value is rejected with its line number rather than
 * skipped. A list that half-imports without saying which half is worse than
 * one that refuses.
 */
export function parseResolvedCsv(text: string): ParseResult {
  const lines = text.split(/\r?\n/).filter((l) => l.length > 0);
  if (lines.length === 0) return { companies: [], rejected: [] };

  const header = parseCsvLine(lines[0]).map((h) => h.trim().toLowerCase());
  const idx = (name: string) => header.indexOf(name);
  const iPlatform = idx('ats_platform');
  const iSlug = idx('ats_slug');
  const iName = idx('name');
  const iDisplay = idx('suggested_display_name');
  const iJobs = idx('open_jobs_at_check');
  const iResolution = idx('resolution_status');

  if (iPlatform === -1 || iSlug === -1) {
    throw new Error('parseResolvedCsv: needs "ats_platform" and "ats_slug" columns');
  }
  if (iName === -1 && iDisplay === -1) {
    throw new Error('parseResolvedCsv: needs a "name" or "suggested_display_name" column');
  }

  const companies: ResolvedCompany[] = [];
  const rejected: ParseResult['rejected'] = [];
  const seen = new Map<string, number>();

  for (let i = 1; i < lines.length; i++) {
    const row = i + 1;
    const f = parseCsvLine(lines[i]);
    const platform = (f[iPlatform] ?? '').trim().toLowerCase();
    const slug = (f[iSlug] ?? '').trim();
    const display = iDisplay >= 0 ? (f[iDisplay] ?? '').trim() : '';
    const plain = iName >= 0 ? (f[iName] ?? '').trim() : '';
    const name = display || plain;

    if (!slug) {
      rejected.push({ row, reason: 'no ats_slug' });
      continue;
    }
    if (!SUPPORTED.includes(platform)) {
      // Not a hard error — the file may legitimately carry platforms we
      // can't ingest yet. Reported so the count is never a surprise.
      rejected.push({ row, reason: `unsupported platform "${platform || '(blank)'}"` });
      continue;
    }
    if (!name) {
      rejected.push({ row, reason: 'no name' });
      continue;
    }
    // A list claiming a row is unresolved contradicts itself; importing it
    // as resolved would launder a guess into a fact.
    if (iResolution >= 0) {
      const status = (f[iResolution] ?? '').trim().toLowerCase();
      if (status && status !== 'resolved') {
        rejected.push({ row, reason: `resolution_status is "${status}", not resolved` });
        continue;
      }
    }

    const key = `${platform}:${slug}`;
    const firstSeen = seen.get(key);
    if (firstSeen !== undefined) {
      rejected.push({ row, reason: `duplicate of row ${firstSeen}` });
      continue;
    }
    seen.set(key, row);

    const jobsRaw = iJobs >= 0 ? (f[iJobs] ?? '').trim() : '';
    const jobs = jobsRaw === '' ? null : Number(jobsRaw);

    companies.push({
      name,
      nameNormalized: normalizeName(name),
      platform: platform as DiscoverablePlatform,
      slug,
      openRoleCount: jobs !== null && Number.isFinite(jobs) ? jobs : null,
      row,
    });
  }

  return { companies, rejected };
}
