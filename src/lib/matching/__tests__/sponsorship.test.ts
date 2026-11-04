import { describe, expect, it } from 'vitest';
import { extractSponsorship } from '@/lib/ingestion/job-facts';
import { requirementRows, qualificationRows } from '../requirements';
import { NO_SPONSORSHIP_RE, sponsorshipRow } from '../sponsorship';

describe('sponsorshipRow', () => {
  describe('for someone who needs sponsorship', () => {
    it('is a miss when the posting refuses it', () => {
      expect(sponsorshipRow('not_offered', true)).toMatchObject({ label: "Doesn't sponsor visas", status: 'unmet' });
    });

    it('is met when the posting offers it', () => {
      expect(sponsorshipRow('offered', true)).toMatchObject({ label: 'Offers visa sponsorship', status: 'met' });
    });

    it("is unclear when the posting doesn't say, which is most postings", () => {
      expect(sponsorshipRow('unstated', true)).toMatchObject({ label: 'Visa sponsorship', status: 'unknown' });
      expect(sponsorshipRow(null, true)?.status).toBe('unknown');
    });
  });

  describe('for everyone else', () => {
    it('only shows when the posting refuses sponsorship', () => {
      expect(sponsorshipRow('offered', false)).toBeNull();
      expect(sponsorshipRow('unstated', null)).toBeNull();
    });

    it("is met for someone who said they won't need it", () => {
      expect(sponsorshipRow('not_offered', false)).toMatchObject({ status: 'met' });
    });

    it('is unclear for someone who has not answered', () => {
      expect(sponsorshipRow('not_offered', null)).toMatchObject({
        label: 'Must already be authorised to work here',
        status: 'unknown',
      });
    });
  });
});

describe('on the card, not in the score', () => {
  const facts = {
    yearsExperienceMin: null,
    educationLevel: null,
    educationEquivalentOk: false,
    sponsorship: 'not_offered',
  };
  const candidate = { yearsExperience: 8, educationLevel: 'bachelors', resumeText: '', needsSponsorship: true };

  it('shows the row on the card', () => {
    expect(requirementRows(facts, candidate)).toContainEqual(
      expect.objectContaining({ label: "Doesn't sponsor visas", status: 'unmet' }),
    );
  });

  it('leaves it out of the rows the score counts', () => {
    expect(qualificationRows(facts, candidate)).toEqual([]);
  });
});

describe('one pattern for the posting reader and the deal breaker', () => {
  it('reads the same phrasings either way', () => {
    for (const text of [
      'We are unable to sponsor visas at this time.',
      'We are not able to sponsor work visas.',
      'The company does not offer sponsorship.',
      'Must be authorized to work without sponsorship.',
    ]) {
      expect(NO_SPONSORSHIP_RE.test(text)).toBe(true);
      expect(extractSponsorship(text)).toBe('not_offered');
    }
  });

  it("doesn't mistake other uses of the word", () => {
    expect(NO_SPONSORSHIP_RE.test('This event is not sponsored by the company.')).toBe(false);
    expect(extractSponsorship('Visa sponsorship is available.')).toBe('offered');
  });
});
