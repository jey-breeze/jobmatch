import { describe, expect, it } from 'vitest';
import { pickByPlace } from '../score';
import type { MatchProfile, Profile } from '@/lib/types';

const profile: Profile = {
  id: 'u',
  email: 'a@b.c',
  full_name: null,
  target_titles: ['Program Manager'],
  seniority: [],
  industries: [],
  locations: ['San Francisco, CA'],
  remote_modes: ['onsite', 'hybrid', 'remote'],
  min_salary: null,
  salary_currency: 'USD',
  company_sizes: [],
  dealbreakers: [],
  onboarding_completed_at: null,
};
const mp: MatchProfile = { profile, resume: null };

const job = (id: string, location: string | null, remote_mode: string | null = 'onsite') => ({ id, location, remote_mode });

describe('pickByPlace', () => {
  const picked = [
    job('boston', 'Boston, MA'),
    job('oakland', 'Oakland, CA'),
    job('unclear', 'United States'),
    job('nyc', 'New York, NY'),
    job('remote', 'Remote', 'remote'),
    job('sf', 'San Francisco, CA'),
  ];

  it('puts jobs in their places first, then unclear, then elsewhere, newest first in each', () => {
    expect(pickByPlace(picked, mp, 10).map((j) => j.id)).toEqual(['oakland', 'remote', 'sf', 'unclear', 'boston', 'nyc']);
  });

  it('still fills the run with jobs elsewhere', () => {
    expect(pickByPlace(picked, mp, 5).map((j) => j.id)).toEqual(['oakland', 'remote', 'sf', 'unclear', 'boston']);
  });

  it('keeps the picker order when no place was chosen', () => {
    const anywhere: MatchProfile = { profile: { ...profile, locations: [] }, resume: null };
    expect(pickByPlace(picked, anywhere, 3).map((j) => j.id)).toEqual(['boston', 'oakland', 'unclear']);
  });
});
