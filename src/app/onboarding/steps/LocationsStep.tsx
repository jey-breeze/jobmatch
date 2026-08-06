'use client';

import { Field } from '@/components/ui';
import { REMOTE_MODES, type RemoteMode } from '@/lib/types';
import { ChipInput, MultiSelectPills } from '../components';
import type { LocationsStepValue } from '../schema';

export interface LocationsStepProps {
  value: LocationsStepValue;
  onChange: (value: LocationsStepValue) => void;
}

/** Step 3: locations (free text chips) + remote tolerance (fixed enum). */
export function LocationsStep({ value, onChange }: LocationsStepProps) {
  return (
    <div>
      <Field label="Locations" help="Cities, regions, or countries you'd work in or relocate to.">
        <ChipInput
          values={value.locations}
          onChange={(locations) => onChange({ ...value, locations })}
          placeholder="e.g. Denver, CO"
        />
      </Field>
      <Field label="Remote tolerance" help="Select every arrangement you'd accept.">
        <MultiSelectPills<RemoteMode>
          options={REMOTE_MODES}
          values={value.remote_modes}
          onChange={(remote_modes) => onChange({ ...value, remote_modes })}
        />
      </Field>
    </div>
  );
}
