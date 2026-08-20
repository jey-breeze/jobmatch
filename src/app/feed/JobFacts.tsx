import { cx } from '@/components/ui';
import type { StatedFacts } from './actions';

/**
 * What the posting states about itself — the "can I even apply?" layer.
 *
 * These are extracted deterministically at ingestion (src/lib/ingestion/
 * job-facts.ts), so they say only what the posting actually said. A field the
 * posting is silent on renders nothing at all: showing "Sponsorship: not
 * stated" for every job would be noise, and showing "no sponsorship" would be
 * a claim the posting never made.
 *
 * Split into two rows on purpose. Requirements are neutral facts you check
 * yourself against; constraints are the things that rule you out, and they get
 * warning weight because finding them at the bottom of a description after
 * writing a cover letter is the worst way to learn them.
 */

const EDUCATION_LABEL: Record<string, string> = {
  associates: "Associate's",
  bachelors: "Bachelor's",
  masters: "Master's",
  phd: 'PhD',
};

const EMPLOYMENT_LABEL: Record<string, string> = {
  full_time: 'Full-time',
  contract: 'Contract',
  internship: 'Internship',
};

const CONSTRAINT_LABEL: Record<string, string> = {
  travel: 'Travel required',
  on_call: 'On-call rotation',
  onsite_required: 'Onsite required',
  no_sponsorship: 'No visa sponsorship',
  contract_only: 'Contract only',
  security_clearance: 'Security clearance',
  unpaid_equity_only: 'Equity-only pay',
};

export function JobFacts({ facts }: { facts: StatedFacts | null }) {
  if (!facts) return null;

  const requirements: string[] = [];

  if (facts.yearsExperienceMin !== null) {
    requirements.push(`${facts.yearsExperienceMin}+ yrs experience`);
  }
  if (facts.educationLevel) {
    // "or equivalent" materially changes whether the degree is a gate, so it
    // travels with the degree rather than being dropped.
    requirements.push(
      `${EDUCATION_LABEL[facts.educationLevel] ?? facts.educationLevel}${
        facts.educationEquivalentOk ? ' (or equivalent)' : ''
      }`,
    );
  }
  if (facts.employmentType !== 'unstated') {
    requirements.push(EMPLOYMENT_LABEL[facts.employmentType] ?? facts.employmentType);
  }
  if (facts.sponsorship === 'offered') {
    requirements.push('Sponsorship available');
  }

  // Deal-breaker flags already cover travel; don't say it twice.
  const constraints = [...facts.dealbreakerFlags];
  if (facts.travelRequired && !constraints.includes('travel')) constraints.push('travel');
  if (facts.sponsorship === 'not_offered' && !constraints.includes('no_sponsorship')) {
    constraints.push('no_sponsorship');
  }

  if (requirements.length === 0 && constraints.length === 0) return null;

  return (
    <div className="border-t border-border pt-3">
      <h4 className="mb-2 text-sm font-bold">What this posting asks for</h4>

      {requirements.length > 0 ? (
        <div className="flex flex-wrap gap-1.5">
          {requirements.map((label) => (
            <span
              key={label}
              className="inline-flex items-center rounded-full bg-background px-2.5 py-1 text-xs font-medium"
            >
              {label}
            </span>
          ))}
        </div>
      ) : null}

      {constraints.length > 0 ? (
        <div className={cx('flex flex-wrap gap-1.5', requirements.length > 0 && 'mt-1.5')}>
          {constraints.map((flag) => (
            <span
              key={flag}
              className="inline-flex items-center gap-1.5 rounded-full bg-danger/10 px-2.5 py-1 text-xs font-semibold text-danger"
            >
              <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-danger" />
              {CONSTRAINT_LABEL[flag] ?? flag.replace(/_/g, ' ')}
            </span>
          ))}
        </div>
      ) : null}
    </div>
  );
}
