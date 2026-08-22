import { describe, expect, it } from 'vitest';
import { normalizeCompanyName } from '@/lib/ingestion/agency-gate';
import { normalizeName, parseResolvedCsv } from '../registry/resolved-list';

const HEADER =
  'action,name,name_normalized,ats_platform,ats_slug,resolution_status,review_status,priority,discovered_via,job_source_config_key,job_source_config_value,suggested_display_name,board_url,open_jobs_at_check,original_list_slug,evidence';

function csv(...rows: string[]): string {
  return [HEADER, ...rows].join('\n');
}

const ROW =
  'insert_new,abby-care,abbycare,ashby,abby-care,resolved,allowed,0,seed_list,board_name,abby-care,Abby Care,https://jobs.ashbyhq.com/abby-care,7,abbycare,evidence';

describe('parseResolvedCsv', () => {
  it('keeps the resolved slug verbatim rather than re-deriving it', () => {
    const { companies } = parseResolvedCsv(csv(ROW));
    expect(companies).toHaveLength(1);
    expect(companies[0].slug).toBe('abby-care');
    expect(companies[0].platform).toBe('ashby');
    expect(companies[0].openRoleCount).toBe(7);
  });

  it('prefers the display name over the slug-shaped name column', () => {
    expect(parseResolvedCsv(csv(ROW)).companies[0].name).toBe('Abby Care');
  });

  it('falls back to the name column when there is no display name', () => {
    const noDisplay = ROW.split(',');
    noDisplay[11] = '';
    expect(parseResolvedCsv(csv(noDisplay.join(','))).companies[0].name).toBe('abby-care');
  });

  it('reads a quoted field containing a comma', () => {
    const row =
      'insert_new,80000hours,80000hours,ashby,80000hours,resolved,allowed,0,seed_list,board_name,80000hours,"80,000 Hours",https://jobs.ashbyhq.com/80000hours,0,80000hours,x';
    expect(parseResolvedCsv(csv(row)).companies[0].name).toBe('80,000 Hours');
  });

  it('treats a blank job count as unknown, not zero', () => {
    const blank = ROW.split(',');
    blank[13] = '';
    expect(parseResolvedCsv(csv(blank.join(','))).companies[0].openRoleCount).toBeNull();
    expect(parseResolvedCsv(csv(ROW.replace(',7,', ',0,'))).companies[0].openRoleCount).toBe(0);
  });

  // Every rejection is reported with its row number. A list that
  // half-imports without saying which half is worse than one that refuses.
  it('rejects a row with no slug', () => {
    const r = ROW.split(',');
    r[4] = '';
    const { companies, rejected } = parseResolvedCsv(csv(r.join(',')));
    expect(companies).toHaveLength(0);
    expect(rejected).toEqual([{ row: 2, reason: 'no ats_slug' }]);
  });

  it('rejects a platform with no adapter', () => {
    const r = ROW.split(',');
    r[3] = 'workday';
    expect(parseResolvedCsv(csv(r.join(','))).rejected[0].reason).toContain('workday');
  });

  it('refuses to import a row the list itself calls unresolved', () => {
    const r = ROW.split(',');
    r[5] = 'unreachable';
    const { companies, rejected } = parseResolvedCsv(csv(r.join(',')));
    expect(companies).toHaveLength(0);
    expect(rejected[0].reason).toContain('unreachable');
  });

  it('keeps the first of a duplicated slug and names the row it clashed with', () => {
    const { companies, rejected } = parseResolvedCsv(csv(ROW, ROW));
    expect(companies).toHaveLength(1);
    expect(rejected).toEqual([{ row: 3, reason: 'duplicate of row 2' }]);
  });

  it('allows the same slug on two different platforms', () => {
    const other = ROW.replace(',ashby,', ',lever,');
    expect(parseResolvedCsv(csv(ROW, other)).companies).toHaveLength(2);
  });

  it('throws when the file is an input list rather than a resolved one', () => {
    expect(() => parseResolvedCsv('name,domain,country,industry\nAcme,acme.com,US,tech')).toThrow(
      /ats_platform/,
    );
  });

  it('handles an empty file', () => {
    expect(parseResolvedCsv('')).toEqual({ companies: [], rejected: [] });
    expect(parseResolvedCsv(HEADER)).toEqual({ companies: [], rejected: [] });
  });
});

describe('normalizeName', () => {
  // The block list is matched on the gate's normalization, so a divergence
  // here would let a blocked agency through under a different spelling.
  it('agrees with the agency gate', () => {
    for (const name of ['Abby Care', '80,000 Hours', 'Bariendo (dba Everself)', 'A&B Co.']) {
      expect(normalizeName(name)).toBe(normalizeCompanyName(name));
    }
  });
});
