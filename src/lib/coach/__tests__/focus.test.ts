import { describe, it, expect } from 'vitest';
import { buildBrief } from '@/lib/documents/brief';
import { mergeSignal, readOverrides } from '@/lib/resume/signal-merge';
import { coachFocus } from '../focus';
import type { RequirementRow } from '@/app/feed/decision-card';
import type { FeatureVector } from '@/lib/types';

const row = (label: string, status: RequirementRow['status']): RequirementRow => ({ label, status });

function briefWith(rows: RequirementRow[]) {
  return buildBrief({
    candidate: mergeSignal(null, readOverrides(null)),
    role: {
      jobId: 'j1',
      title: 'Program Manager',
      company: 'Acme',
      location: null,
      remoteMode: null,
      seniorityLevel: null,
      employmentType: 'full_time',
      url: null,
      postedAt: null,
      synopsis: null,
      description: null,
    },
    asks: [],
    rows,
    score: 71,
  });
}

describe('coachFocus', () => {
  it('returns the card’s unmet rows as gaps and met rows as strengths', () => {
    const brief = briefWith([
      row('A', 'met'),
      row('B', 'met'),
      row('C', 'met'),
      row('D', 'unmet'),
      row('E', 'unmet'),
    ]);

    const focus = coachFocus(brief, null);

    expect(focus.strengths.map((r) => r.label)).toEqual(['A', 'B', 'C']);
    expect(focus.gaps.map((r) => r.label)).toEqual(['D', 'E']);
    expect(focus.weakFeatures).toEqual([]);
  });

  it('excludes unknown rows from both gaps and strengths', () => {
    const focus = coachFocus(briefWith([row('A', 'met'), row('B', 'unknown'), row('C', 'unmet')]), null);
    expect(focus.strengths.map((r) => r.label)).toEqual(['A']);
    expect(focus.gaps.map((r) => r.label)).toEqual(['C']);
  });

  it('ranks weak candidate-controlled features worst-first, capped at four', () => {
    const features: Partial<FeatureVector> = {
      title_match: 0.3,
      skills_match: 0.55,
      experience_match: 0.9, // strong, excluded
      seniority_match: 0.2,
      industry_match: 0.59,
      education_match: 0.1,
      location_match: 0.01, // low but not candidate-controlled, excluded
    };

    const focus = coachFocus(briefWith([]), features);

    // Five are under 0.6; capped at four, so industry_match (0.59) is dropped.
    expect(focus.weakFeatures.map((f) => f.name)).toEqual([
      'education_match',
      'seniority_match',
      'title_match',
      'skills_match',
    ]);
    expect(focus.weakFeatures[0].label).toBe('education');
    expect(focus.weakFeatures.some((f) => f.name === 'location_match')).toBe(false);
  });

  it('has no weak features when every controlled dimension is strong', () => {
    const features: Partial<FeatureVector> = {
      title_match: 0.8,
      skills_match: 0.7,
      experience_match: 0.9,
    };
    expect(coachFocus(briefWith([]), features).weakFeatures).toEqual([]);
  });
});
