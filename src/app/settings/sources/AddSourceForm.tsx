'use client';

import { useActionState, useState } from 'react';
import { Alert, Button, Field, Input } from '@/components/ui';
import type { JobSourceType, SourceConfigField } from '@/lib/types';
import { createSource } from './actions';
import { initialSourceFormState } from './form-state';

/** Plain-data mirror of JobSourceAdapter — safe to pass from a Server Component. */
export interface AdapterMeta {
  type: JobSourceType;
  label: string;
  description: string;
  keyless: boolean;
  configFields: SourceConfigField[];
}

export function AddSourceForm({ adapters }: { adapters: AdapterMeta[] }) {
  const [state, formAction, pending] = useActionState(createSource, initialSourceFormState);
  const [selectedType, setSelectedType] = useState<JobSourceType>(adapters[0]?.type ?? 'remotive');

  const adapter = adapters.find((a) => a.type === selectedType) ?? adapters[0];

  return (
    <form action={formAction} className="space-y-1">
      <Field label="Source type">
        <select
          name="type"
          value={selectedType}
          onChange={(e) => setSelectedType(e.target.value as JobSourceType)}
          className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm outline-none focus:border-accent focus:ring-1 focus:ring-accent"
        >
          {adapters.map((a) => (
            <option key={a.type} value={a.type}>
              {a.label}
              {a.keyless ? '' : ' (needs API key)'}
            </option>
          ))}
        </select>
        {adapter ? (
          <p className="mt-1 text-xs text-muted">
            {adapter.description}
            {!adapter.keyless ? ' This source needs an API key.' : ''}
          </p>
        ) : null}
      </Field>

      <Field label="Name" help="A label for this source in your list, e.g. company or board name.">
        <Input name="name" required placeholder={adapter?.label} />
      </Field>

      {adapter?.configFields.map((field) => (
        <Field key={field.key} label={field.label} help={field.help}>
          <Input
            name={`config.${field.key}`}
            type={field.secret ? 'password' : 'text'}
            placeholder={field.placeholder}
            required={field.required}
          />
        </Field>
      ))}

      {state.error ? (
        <div className="mb-4">
          <Alert tone="error">{state.error}</Alert>
        </div>
      ) : null}
      {state.notice ? (
        <div className="mb-4">
          <Alert tone="success">{state.notice}</Alert>
        </div>
      ) : null}

      <Button type="submit" disabled={pending}>
        {pending ? 'Adding…' : 'Add source'}
      </Button>
    </form>
  );
}
