import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/db';
import { promoteAllowedCompanies } from '../registry/promote';
import type { DiscoveredSlug } from '../registry/discover';

type CompanyRow = Database['public']['Tables']['companies']['Row'];

function fakeCompany(id: string, platform: string, slug: string): CompanyRow {
  return {
    id,
    name: slug,
    name_normalized: slug,
    domain: null,
    ats_platform: platform,
    ats_slug: slug,
    resolution_status: 'resolved',
    review_status: 'allowed',
    job_source_id: null,
    priority: 0,
    last_checked_at: null,
    created_at: '2026-01-01T00:00:00Z',
    discovered_via: null,
  } as CompanyRow;
}

/** Chainable mock covering `.from('companies').select().eq().eq().is().range()`
 * (paginated list), `.from('companies').update().eq()`, and
 * `.from('job_sources').insert().select().single()`. */
function mockSupabase(companies: CompanyRow[]) {
  const ranges: Array<[number, number]> = [];
  const insertedSources: unknown[] = [];
  let idCounter = 0;

  const client = {
    from: vi.fn((table: string) => {
      if (table === 'companies') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              eq: vi.fn(() => ({
                is: vi.fn(() => ({
                  range: vi.fn((from: number, to: number) => {
                    ranges.push([from, to]);
                    return Promise.resolve({ data: companies.slice(from, to + 1), error: null });
                  }),
                })),
              })),
            })),
          })),
          update: vi.fn(() => ({
            eq: vi.fn(() => Promise.resolve({ data: null, error: null })),
          })),
        };
      }
      // job_sources
      return {
        insert: vi.fn((payload: unknown) => {
          insertedSources.push(payload);
          return {
            select: vi.fn(() => ({
              single: vi.fn(() =>
                Promise.resolve({ data: { id: `src-${idCounter++}` }, error: null }),
              ),
            })),
          };
        }),
      };
    }),
  };
  return { client: client as unknown as SupabaseClient<Database>, ranges, insertedSources };
}

describe('promoteAllowedCompanies', () => {
  it('splits promoted companies into own (this run) vs backlog (other runs)', async () => {
    // Two of these three match `ownCandidates`; one is backlog left over
    // from some other run.
    const companies = [
      fakeCompany('c1', 'greenhouse', 'mine1'),
      fakeCompany('c2', 'greenhouse', 'mine2'),
      fakeCompany('c3', 'ashby', 'backlog1'),
    ];
    const { client } = mockSupabase(companies);
    const ownCandidates: DiscoveredSlug[] = [
      { platform: 'greenhouse', slug: 'mine1' },
      { platform: 'greenhouse', slug: 'mine2' },
    ];

    const result = await promoteAllowedCompanies(client, ownCandidates);

    expect(result.promoted).toBe(3);
    expect(result.ownPromoted).toBe(2);
    expect(result.backlogPromoted).toBe(1);
    expect(result.skipped).toBe(0);
  });

  it('promotes a Workday board with its site URL and a readable name', async () => {
    const companies = [
      fakeCompany('c1', 'workday', 'nvidia/wd5/nvidiaexternalcareersite'),
      fakeCompany('c2', 'workday', 'not a workday slug'),
    ];
    const { client, insertedSources } = mockSupabase(companies);

    const result = await promoteAllowedCompanies(client, []);

    expect(result.promoted).toBe(1);
    expect(result.skipped).toBe(1);
    expect(insertedSources).toEqual([
      {
        user_id: null,
        name: 'nvidia (workday)',
        type: 'workday',
        // No company_name: the adapter reads the brand from Workday itself.
        config: { site_url: 'https://nvidia.wd5.myworkdayjobs.com/nvidiaexternalcareersite' },
        active: true,
      },
    ]);
  });

  it('treats everything as backlog when ownCandidates is empty', async () => {
    const companies = [fakeCompany('c1', 'greenhouse', 'someco')];
    const { client } = mockSupabase(companies);

    const result = await promoteAllowedCompanies(client, []);

    expect(result.promoted).toBe(1);
    expect(result.ownPromoted).toBe(0);
    expect(result.backlogPromoted).toBe(1);
  });

  it('paginates past PostgREST\'s 1000-row response cap', async () => {
    const companies = Array.from({ length: 1002 }, (_, i) =>
      fakeCompany(`c${i}`, 'greenhouse', `co${i}`),
    );
    const { client, ranges } = mockSupabase(companies);

    const result = await promoteAllowedCompanies(client, []);

    expect(ranges).toEqual([[0, 999], [1000, 1999]]);
    expect(result.promoted).toBe(1002);
  });
});
