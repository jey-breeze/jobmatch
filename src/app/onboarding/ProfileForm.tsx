'use client';

/**
 * Standalone, editable version of every onboarding step, meant for reuse on
 * the Settings page. Same controlled step components as `OnboardingWizard`,
 * but rendered together on one page with a single Save action instead of a
 * step-by-step flow — nothing here assumes it's running inside the wizard.
 */
import { useState, useTransition } from 'react';
import { Card, Button, Alert } from '@/components/ui';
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
import { updateProfile, type ResumeSummary } from './actions';

export interface ProfileFormProps {
  profile: Profile;
  activeResume?: ResumeSummary | null;
  onSaved?: () => void;
}

export function ProfileForm({ profile, activeResume = null, onSaved }: ProfileFormProps) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);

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

  function handleSave() {
    setError(null);
    setSuccess(false);
    startTransition(async () => {
      const result = await updateProfile({
        ...titles,
        ...industries,
        ...locations,
        ...salary,
        ...companySizes,
        ...dealbreakers,
      });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setSuccess(true);
      onSaved?.();
    });
  }

  return (
    <div className="space-y-6">
      <Card>
        <h2 className="mb-4 text-sm font-semibold uppercase tracking-wide text-muted">Target roles</h2>
        <TitlesStep value={titles} onChange={setTitles} />
      </Card>
      <Card>
        <h2 className="mb-4 text-sm font-semibold uppercase tracking-wide text-muted">Industries</h2>
        <IndustriesStep value={industries} onChange={setIndustries} />
      </Card>
      <Card>
        <h2 className="mb-4 text-sm font-semibold uppercase tracking-wide text-muted">Locations</h2>
        <LocationsStep value={locations} onChange={setLocations} />
      </Card>
      <Card>
        <h2 className="mb-4 text-sm font-semibold uppercase tracking-wide text-muted">Salary</h2>
        <SalaryStep value={salary} onChange={setSalary} />
      </Card>
      <Card>
        <h2 className="mb-4 text-sm font-semibold uppercase tracking-wide text-muted">Company size</h2>
        <CompanySizeStep value={companySizes} onChange={setCompanySizes} />
      </Card>
      <Card>
        <h2 className="mb-4 text-sm font-semibold uppercase tracking-wide text-muted">Dealbreakers</h2>
        <DealbreakersStep value={dealbreakers} onChange={setDealbreakers} />
      </Card>
      <Card>
        <h2 className="mb-4 text-sm font-semibold uppercase tracking-wide text-muted">Resume</h2>
        <ResumeStep activeResume={activeResume} />
      </Card>

      {error ? <Alert tone="error">{error}</Alert> : null}
      {success ? <Alert tone="success">Profile updated.</Alert> : null}

      <Button onClick={handleSave} disabled={pending}>
        {pending ? 'Saving…' : 'Save changes'}
      </Button>
    </div>
  );
}
