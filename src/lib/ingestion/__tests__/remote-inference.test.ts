import { describe, expect, it } from 'vitest';
import { inferRemoteMode, inferRemoteModeFrom } from '../normalize';

/**
 * Regression cover for a bug found in review: adapters originally concatenated
 * the full (up to 12k char) description into the remote-inference text, and
 * because "hybrid" is tested first, any posting that merely mentioned hybrid
 * work anywhere got misclassified. Remote fit is a heavily weighted scoring
 * feature, so this skewed match scores.
 */
describe('inferRemoteModeFrom', () => {
  it('trusts location and title over the description', () => {
    expect(
      inferRemoteModeFrom({
        location: 'Remote',
        title: 'Senior Engineer',
        description:
          'We are a distributed company. Some of our teams work hybrid out of our NYC office.',
      }),
    ).toBe('remote');
  });

  it('ignores an incidental mention of hybrid buried in the description', () => {
    expect(
      inferRemoteModeFrom({
        location: 'Remote - US',
        title: 'Backend Engineer',
        description: 'Perks include a hybrid gym membership and on-site parking at HQ.',
      }),
    ).toBe('remote');
  });

  it('still reads an explicit statement when location and title say nothing', () => {
    expect(
      inferRemoteModeFrom({
        location: null,
        title: 'Product Designer',
        description: 'This role is fully remote across the EU.',
      }),
    ).toBe('remote');

    expect(
      inferRemoteModeFrom({
        location: null,
        title: 'Product Designer',
        description: 'We run a hybrid schedule of 3 days per week in the office.',
      }),
    ).toBe('hybrid');

    expect(
      inferRemoteModeFrom({
        location: null,
        title: 'Lab Technician',
        description: 'This position is on-site only at our Boston facility.',
      }),
    ).toBe('onsite');
  });

  it('returns null rather than guessing when nothing is stated', () => {
    expect(
      inferRemoteModeFrom({
        location: 'New York, NY',
        title: 'Analyst',
        description: 'Join a growing team doing great work with excellent benefits.',
      }),
    ).toBeNull();
  });

  it('only consults the first stretch of a long description', () => {
    const padding = 'Great benefits and a supportive team culture. '.repeat(200);
    expect(
      inferRemoteModeFrom({
        location: null,
        title: 'Engineer',
        description: `${padding} This role is fully remote.`,
      }),
    ).toBeNull();
  });

  it('leaves the loose single-field helper untouched for short high-signal text', () => {
    expect(inferRemoteMode('Remote')).toBe('remote');
    expect(inferRemoteMode('Hybrid - London')).toBe('hybrid');
    expect(inferRemoteMode('On-site, Austin TX')).toBe('onsite');
    expect(inferRemoteMode('New York, NY')).toBeNull();
  });
});
