'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Card, Button, Alert, cx } from '@/components/ui';
import type { Profile } from '@/lib/types';
import {
  TitlesStep,
  IndustriesStep,
  LocationsStep,
  SalaryStep,
  CompanySizeStep,
  DealbreakersStep,
  ResumeStep,
} from './steps';
import {
  saveTitlesStep,
  saveIndustriesStep,
  saveLocationsStep,
  saveSalaryStep,
  saveCompanySizeStep,
  saveDealbreakersStep,
  completeOnboarding,
  type ActionResult,
  type ResumeSummary,
} from './actions';

const STEP_LABELS = [
  'Titles',
  'Industries',
  'Locations',
  'Salary',
  'Company size',
  'Dealbreakers',
  'Resume',
] as const;
const TOTAL_STEPS = STEP_LABELS.length;

function clampStep(step: number): number {
  if (Number.isNaN(step)) return 1;
  return Math.min(Math.max(step, 1), TOTAL_STEPS);
}

export interface OnboardingWizardProps {
  profile: Profile;
  initialStep: number;
  activeResume: ResumeSummary | null;
}

export function OnboardingWizard({ profile, initialStep, activeResume }: OnboardingWizardProps) {
  const router = useRouter();
  const [step, setStep] = useState(() => clampStep(initialStep));
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const [titles, setTitles] = useState({ target_titles: profile.target_titles, seniority: profile.seniority });
  const [industries, setIndustries] = useState({ industries: profile.industries });
  const [locations, setLocations] = useState({
    locations: profile.locations,
    remote_modes: profile.remote_modes,
  });
  const [salary, setSalary] = useState({
    min_salary: profile.min_salary,
    salary_currency: profile.salary_currency,
  });
  const [companySizes, setCompanySizes] = useState({ company_sizes: profile.company_sizes });
  const [dealbreakers, setDealbreakers] = useState({ dealbreakers: profile.dealbreakers });

  function goToStep(next: number) {
    const clamped = clampStep(next);
    setStep(clamped);
    setError(null);
    router.replace(`/onboarding?step=${clamped}`, { scroll: false });
  }

  async function saveCurrentStep(): Promise<ActionResult> {
    switch (step) {
      case 1:
        return saveTitlesStep(titles);
      case 2:
        return saveIndustriesStep(industries);
      case 3:
        return saveLocationsStep(locations);
      case 4:
        return saveSalaryStep(salary);
      case 5:
        return saveCompanySizeStep(companySizes);
      case 6:
        return saveDealbreakersStep(dealbreakers);
      default:
        return { ok: true };
    }
  }

  function handleNext() {
    setError(null);
    startTransition(async () => {
      const result = await saveCurrentStep();
      if (!result.ok) {
        setError(result.error);
        return;
      }
      goToStep(step + 1);
    });
  }

  function handleBack() {
    goToStep(step - 1);
  }

  function handleFinish() {
    setError(null);
    startTransition(async () => {
      const result = await completeOnboarding();
      if (result && !result.ok) {
        setError(result.error);
      }
      // On success, completeOnboarding() redirects server-side and this
      // component unmounts before we get here.
    });
  }

  return (
    <Card className="mx-auto w-full max-w-xl">
      <ol className="mb-6 flex flex-wrap gap-2">
        {STEP_LABELS.map((label, index) => {
          const n = index + 1;
          const active = n === step;
          const done = n < step;
          return (
            <li
              key={label}
              className={cx(
                'rounded-full px-2.5 py-1 text-xs font-medium',
                active
                  ? 'bg-accent text-accent-fg'
                  : done
                    ? 'bg-border/60 text-foreground'
                    : 'bg-background text-muted',
              )}
            >
              {n}. {label}
            </li>
          );
        })}
      </ol>

      {error ? (
        <div className="mb-4">
          <Alert tone="error">{error}</Alert>
        </div>
      ) : null}

      {step === 1 ? <TitlesStep value={titles} onChange={setTitles} /> : null}
      {step === 2 ? <IndustriesStep value={industries} onChange={setIndustries} /> : null}
      {step === 3 ? <LocationsStep value={locations} onChange={setLocations} /> : null}
      {step === 4 ? <SalaryStep value={salary} onChange={setSalary} /> : null}
      {step === 5 ? <CompanySizeStep value={companySizes} onChange={setCompanySizes} /> : null}
      {step === 6 ? <DealbreakersStep value={dealbreakers} onChange={setDealbreakers} /> : null}
      {step === 7 ? <ResumeStep activeResume={activeResume} /> : null}

      <div className="mt-6 flex items-center justify-between">
        <Button variant="secondary" onClick={handleBack} disabled={step === 1 || pending}>
          Back
        </Button>
        {step < TOTAL_STEPS ? (
          <Button onClick={handleNext} disabled={pending}>
            {pending ? 'Saving…' : 'Next'}
          </Button>
        ) : (
          <Button onClick={handleFinish} disabled={pending}>
            {pending ? 'Finishing…' : 'Finish'}
          </Button>
        )}
      </div>
    </Card>
  );
}
