import { describe, expect, it } from 'vitest';
import type { FeatureVector } from '@/lib/types';
import {
  levelTile,
  metCount,
  payTile,
  pickDimensions,
  postedTile,
  requirementRows,
  whereTile,
} from '../decision-card';
import type { StatedFacts } from '../actions';

const facts = (over: Partial<StatedFacts> = {}): StatedFacts => ({
  seniorityLevel: null,
  educationLevel: null,
  educationEquivalentOk: false,
  yearsExperienceMin: null,
  employmentType: 'unstated',
  sponsorship: 'unstated',
  travelRequired: false,
  dealbreakerFlags: [],
  ...over,
});

describe('payTile', () => {
  it('compacts a range so it cannot wrap', () => {
    expect(payTile(126_500, 203_500, 'USD', 'year').value).toBe('$126.5k–203.5k');
  });

  it('drops a trailing .0 rather than printing $120.0k', () => {
    expect(payTile(120_000, 160_000, 'USD', 'year').value).toBe('$120k–160k');
  });

  it('keeps the handoff\'s own example precise, at the tighter size', () => {
    const tile = payTile(126_500, 203_500, 'USD', 'year');
    expect(tile.value).toBe('$126.5k–203.5k');
    expect(tile.long).toBe(true);
  });

  it('drops the decimals when even that would overflow', () => {
    const wide = payTile(1_126_500, 2_203_500, 'USD', 'year');
    expect(wide.value).toBe('$1127k–2204k');
    expect(wide.long).toBe(false);
  });

  it('shows hourly pay hourly, never the annualized figure', () => {
    // Stored annualized (2080h); the posting said $18/hr and that is what shows.
    expect(payTile(37_440, null, 'USD', 'hour').value).toBe('$18.00/hr');
  });

  it('marks a silent posting as missing rather than guessing zero', () => {
    const tile = payTile(null, null, 'USD', 'year');
    expect(tile.value).toBe('Not posted');
    expect(tile.missing).toBe(true);
  });

  it('handles a single figure', () => {
    expect(payTile(150_000, 150_000, 'USD', 'year').value).toBe('$150k');
  });
});

describe('whereTile', () => {
  it('leads with the mode', () => {
    expect(whereTile('New York, NY', 'hybrid').value).toBe('Hybrid · New York, NY');
  });

  it('falls back to whichever half exists', () => {
    expect(whereTile(null, 'remote').value).toBe('Remote');
    expect(whereTile('Portland, OR', null).value).toBe('Portland, OR');
  });

  it('says so when the posting states neither', () => {
    expect(whereTile(null, null)).toMatchObject({ value: 'Not stated', missing: true });
  });
});

describe('levelTile', () => {
  // The rule: state what the posting said, never infer a level.
  it('uses the level the title stated', () => {
    expect(levelTile('senior', 8).value).toBe('Senior');
  });

  it('renames junior to Entry, matching the rest of the app', () => {
    expect(levelTile('junior', null).value).toBe('Entry');
  });

  it('falls back to the years asked for, not a level derived from them', () => {
    expect(levelTile(null, 5).value).toBe('5+ yrs');
  });

  it('says nothing when the posting stated nothing', () => {
    expect(levelTile(null, null)).toMatchObject({ value: 'Not stated', missing: true });
    expect(levelTile(null, 0)).toMatchObject({ value: 'Not stated', missing: true });
  });
});

describe('postedTile', () => {
  it('marks an unparseable date missing rather than inventing an age', () => {
    expect(postedTile(null)).toMatchObject({ value: 'Unknown', missing: true });
  });
});

describe('requirementRows', () => {
  const candidate = { yearsExperience: 8, educationLevel: 'bachelors' };

  it('keeps source order and does not float unmet rows', () => {
    const rows = requirementRows(
      facts({ yearsExperienceMin: 10, educationLevel: 'bachelors', employmentType: 'full_time' }),
      candidate,
    );
    expect(rows.map((r) => r.status)).toEqual(['unmet', 'met', 'met']);
  });

  it('compares years against the résumé', () => {
    const [row] = requirementRows(facts({ yearsExperienceMin: 5 }), candidate);
    expect(row).toMatchObject({ status: 'met', reason: 'your résumé shows 8' });
  });

  it('treats "or equivalent" as satisfiable without the degree', () => {
    const [row] = requirementRows(
      facts({ educationLevel: 'masters', educationEquivalentOk: true }),
      candidate,
    );
    expect(row.status).toBe('met');
    expect(row.label).toBe("Master's or equivalent");
  });

  it('marks a stated ask unknown when the résumé cannot answer it', () => {
    const [row] = requirementRows(facts({ yearsExperienceMin: 5 }), {
      yearsExperience: null,
      educationLevel: null,
    });
    expect(row.status).toBe('unknown');
  });

  // Silence is not a requirement. A posting that never mentioned a degree must
  // not produce a degree row at all.
  it('emits no row for a field the posting is silent on', () => {
    expect(requirementRows(facts(), candidate)).toEqual([]);
  });

  it('derives the met count rather than storing it', () => {
    const rows = requirementRows(
      facts({ yearsExperienceMin: 10, educationLevel: 'bachelors' }),
      candidate,
    );
    expect(metCount(rows)).toEqual({ met: 1, total: 2 });
  });
});

describe('pickDimensions', () => {
  const features = {
    title_match: 0.95,
    skills_match: 0.5,
    experience_match: 0.98,
    seniority_match: 0.67,
    education_match: 0.5,
    industry_match: 0.5,
    location_match: 0.5,
    remote_match: 0.5,
    salary_match: 0.5,
    recency: 0.5,
    company_size_match: 0.5,
  } as unknown as FeatureVector;

  it('always shows the two anchors plus two more', () => {
    const dims = pickDimensions(features);
    expect(dims).toHaveLength(4);
    expect(dims.slice(0, 2).map((d) => d.label)).toEqual(['Title', 'Skills']);
  });

  // The section is headed "why it ranked here", so the free slots go to what
  // is costing the most points — weighted loss, not raw value.
  it('ranks by weighted point loss, not by lowest value', () => {
    const spread = {
      ...features,
      experience_match: 0.5, // weight 1.8 -> loses 0.90
      company_size_match: 0.4, // weight 0.5 -> loses 0.30, lower value but cheaper
      recency: 1,
      education_match: 1,
      industry_match: 1,
      location_match: 1,
      remote_match: 1,
      salary_match: 1,
      seniority_match: 1,
    } as FeatureVector;
    const labels = pickDimensions(spread).map((d) => d.label);
    expect(labels.slice(0, 2)).toEqual(['Title', 'Skills']);
    expect(labels).toContain('Experience');
    expect(labels).not.toContain('Company size');
  });

  it('leaves a perfect dimension off, however striking', () => {
    const spread = { ...features, salary_match: 1, seniority_match: 0.2 } as FeatureVector;
    const labels = pickDimensions(spread).map((d) => d.label);
    expect(labels).toContain('Seniority');
    expect(labels).not.toContain('Salary');
  });

  it('flags exactly one weakest row when scores differ', () => {
    const spread = { ...features, seniority_match: 0.3 } as FeatureVector;
    expect(pickDimensions(spread).filter((d) => d.weakest)).toHaveLength(1);
  });

  // Real card: a job scoring 88 rendered Title/Skills/Salary/Remote all at 100
  // and captioned "weakest: title 100" — naming a problem that did not exist.
  it('names no weakest when every dimension is equal', () => {
    const flat = Object.fromEntries(
      Object.keys(features).map((k) => [k, 1]),
    ) as unknown as FeatureVector;
    expect(pickDimensions(flat).filter((d) => d.weakest)).toHaveLength(0);
  });

  it('returns nothing when the job has no signals yet', () => {
    expect(pickDimensions(null)).toEqual([]);
  });
});
