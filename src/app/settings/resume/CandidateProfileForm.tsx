'use client';

import { useState, useTransition } from 'react';
import { Alert, Button, cx } from '@/components/ui';
import { EXPERIENCE_AREAS, AREA_LABELS, type ExperienceArea } from '@/lib/experience-areas';
import { EDUCATION_LABELS, EDUCATION_LEVELS } from '@/lib/education';
import { SENIORITY_LABELS, SENIORITY_LEVELS, type ResumeSignal } from '@/lib/types';
import {
  provenanceFor,
  type EditableField,
  type ResumeOverrides,
} from '@/lib/resume/signal-merge';
import { saveResumeOverrides } from './actions';

/**
 * What we read off the résumé, and a way to correct it.
 *
 * Editable rather than read-only on purpose: a page that shows you the parse
 * is wrong and offers nothing but "re-upload and hope" is a diagnosis without
 * a treatment. These values decide whether a job card says met or unmet, so
 * being able to fix them matters more than being able to see them.
 *
 * Every field shows where it came from. An empty box otherwise invites someone
 * to fill in something we deliberately declined to guess — an absent location
 * means the résumé header states none, not that we failed to look.
 */
export function CandidateProfileForm({
  parsed,
  overrides,
}: {
  parsed: ResumeSignal;
  overrides: ResumeOverrides;
}) {
  const [draft, setDraft] = useState<ResumeSignal>({ ...parsed, ...overrides });
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<EditableField, string>>>({});
  const [message, setMessage] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const [isPending, startTransition] = useTransition();

  const changed = (field: EditableField): boolean =>
    JSON.stringify(draft[field]) !== JSON.stringify(parsed[field]);

  function set<K extends EditableField>(field: K, value: ResumeSignal[K]) {
    setDraft((d) => ({ ...d, [field]: value }));
    setMessage(null);
  }

  function reset(field: EditableField) {
    setDraft((d) => ({ ...d, [field]: parsed[field] }));
    setMessage(null);
  }

  function save() {
    setMessage(null);
    setFieldErrors({});
    startTransition(async () => {
      // Only what differs from the parse is stored, so a later re-upload that
      // gets a field right is not shadowed by a correction agreeing with it.
      const diff: ResumeOverrides = {};
      for (const field of Object.keys(parsed) as EditableField[]) {
        if (field in draft && changed(field)) {
          Object.assign(diff, { [field]: draft[field] });
        }
      }

      const res = await saveResumeOverrides(diff);
      if (res.error) {
        setFieldErrors(res.fieldErrors);
        setMessage({ tone: 'error', text: res.error });
        return;
      }
      setMessage({
        tone: 'success',
        text: `Saved. Rescored ${res.rescored.toLocaleString()} ${res.rescored === 1 ? 'match' : 'matches'}.`,
      });
    });
  }

  const dirty = (Object.keys(parsed) as EditableField[]).some(
    (f) => f in draft && changed(f),
  );

  return (
    <div className="space-y-5">
      <Field
        label="Years of experience"
        field="years_experience"
        value={draft.years_experience}
        changed={changed('years_experience')}
        error={fieldErrors.years_experience}
        onReset={() => reset('years_experience')}
      >
        <input
          type="number"
          min={0}
          max={60}
          value={draft.years_experience ?? ''}
          onChange={(e) =>
            set('years_experience', e.target.value === '' ? null : Number(e.target.value))
          }
          className={inputClass}
        />
      </Field>

      <Field
        label="Experience by area"
        field="experience_areas"
        value={draft.experience_areas}
        changed={changed('experience_areas')}
        error={fieldErrors.experience_areas}
        onReset={() => reset('experience_areas')}
      >
        <AreaEditor
          areas={draft.experience_areas}
          onChange={(next) => set('experience_areas', next)}
        />
      </Field>

      <Field
        label="Highest completed degree"
        field="education_level"
        value={draft.education_level}
        changed={changed('education_level')}
        error={fieldErrors.education_level}
        onReset={() => reset('education_level')}
      >
        <select
          value={draft.education_level ?? ''}
          onChange={(e) =>
            set('education_level', (e.target.value || null) as ResumeSignal['education_level'])
          }
          className={inputClass}
        >
          <option value="">None stated</option>
          {EDUCATION_LEVELS.map((level) => (
            <option key={level} value={level}>
              {EDUCATION_LABELS[level]}
            </option>
          ))}
        </select>
      </Field>

      <Field
        label="Level"
        field="seniority"
        value={draft.seniority}
        changed={changed('seniority')}
        error={fieldErrors.seniority}
        onReset={() => reset('seniority')}
      >
        <select
          value={draft.seniority ?? ''}
          onChange={(e) => set('seniority', (e.target.value || null) as ResumeSignal['seniority'])}
          className={inputClass}
        >
          <option value="">Not stated</option>
          {SENIORITY_LEVELS.map((level) => (
            <option key={level} value={level}>
              {SENIORITY_LABELS[level]}
            </option>
          ))}
        </select>
      </Field>

      <Field
        label="Location"
        field="location"
        value={draft.location}
        changed={changed('location')}
        error={fieldErrors.location}
        onReset={() => reset('location')}
      >
        <input
          type="text"
          value={draft.location ?? ''}
          placeholder="e.g. Denver, CO"
          onChange={(e) => set('location', e.target.value.trim() || null)}
          className={inputClass}
        />
      </Field>

      <Field
        label="Titles"
        field="titles"
        value={draft.titles}
        changed={changed('titles')}
        error={fieldErrors.titles}
        onReset={() => reset('titles')}
      >
        <ListEditor values={draft.titles} max={8} onChange={(v) => set('titles', v)} />
      </Field>

      <Field
        label="Industries"
        field="industries"
        value={draft.industries}
        changed={changed('industries')}
        error={fieldErrors.industries}
        onReset={() => reset('industries')}
      >
        <ListEditor values={draft.industries} max={8} onChange={(v) => set('industries', v)} />
      </Field>

      <Field
        label="Skills"
        field="skills"
        value={draft.skills}
        changed={changed('skills')}
        error={fieldErrors.skills}
        onReset={() => reset('skills')}
      >
        <ListEditor values={draft.skills} max={15} onChange={(v) => set('skills', v)} />
      </Field>

      {message ? <Alert tone={message.tone}>{message.text}</Alert> : null}

      <div className="flex items-center gap-3 border-t border-border pt-4">
        <Button onClick={save} disabled={!dirty || isPending}>
          {isPending ? 'Saving and rescoring…' : 'Save and rescore'}
        </Button>
        {dirty && !isPending ? (
          <span className="text-xs text-muted">
            Saving rescores every match — your feed order will change.
          </span>
        ) : null}
      </div>
    </div>
  );
}

const inputClass =
  'w-full rounded-lg border border-border bg-surface px-2.5 py-1.5 text-sm outline-none focus:border-accent focus:ring-1 focus:ring-accent';

function Field({
  label,
  field,
  value,
  changed,
  error,
  onReset,
  children,
}: {
  label: string;
  field: EditableField;
  value: unknown;
  changed: boolean;
  error?: string;
  onReset: () => void;
  children: React.ReactNode;
}) {
  return (
    <div>
      <div className="mb-1 flex items-baseline gap-2">
        <label className="text-sm font-semibold">{label}</label>
        {changed ? (
          <>
            <span className="rounded-full bg-accent-soft px-2 py-0.5 text-[11px] font-semibold text-accent-dark">
              you changed this
            </span>
            <button
              type="button"
              onClick={onReset}
              className="text-xs text-muted underline hover:text-foreground"
            >
              reset
            </button>
          </>
        ) : null}
      </div>
      {children}
      <p className={cx('mt-1 text-xs', error ? 'text-danger' : 'text-muted')}>
        {error ?? provenanceFor(field, value)}
      </p>
    </div>
  );
}

/** Years attributed to each kind of work — the rows that answer a scoped ask. */
function AreaEditor({
  areas,
  onChange,
}: {
  areas: { area: string; years: number }[];
  onChange: (next: { area: string; years: number }[]) => void;
}) {
  const used = new Set(areas.map((a) => a.area));
  const available = EXPERIENCE_AREAS.filter((a) => !used.has(a));

  return (
    <div className="space-y-2">
      {areas.map((entry, i) => (
        <div key={entry.area} className="flex items-center gap-2">
          <select
            value={entry.area}
            onChange={(e) => {
              const next = [...areas];
              next[i] = { ...entry, area: e.target.value };
              onChange(next);
            }}
            className={cx(inputClass, 'flex-1')}
          >
            <option value={entry.area}>{AREA_LABELS[entry.area as ExperienceArea] ?? entry.area}</option>
            {available.map((a) => (
              <option key={a} value={a}>
                {AREA_LABELS[a]}
              </option>
            ))}
          </select>
          <input
            type="number"
            min={0}
            max={60}
            value={entry.years}
            onChange={(e) => {
              const next = [...areas];
              next[i] = { ...entry, years: Number(e.target.value) };
              onChange(next);
            }}
            className={cx(inputClass, 'w-20')}
            aria-label={`Years in ${entry.area}`}
          />
          <button
            type="button"
            onClick={() => onChange(areas.filter((_, j) => j !== i))}
            className="shrink-0 rounded-lg border border-border px-2 py-1.5 text-xs text-muted hover:text-danger"
            aria-label={`Remove ${entry.area}`}
          >
            Remove
          </button>
        </div>
      ))}
      {available.length > 0 && areas.length < 6 ? (
        <button
          type="button"
          onClick={() => onChange([...areas, { area: available[0], years: 1 }])}
          className="text-xs font-medium text-accent hover:underline"
        >
          + Add an area
        </button>
      ) : null}
    </div>
  );
}

/** A capped list of short strings — titles, industries, skills. */
function ListEditor({
  values,
  max,
  onChange,
}: {
  values: string[];
  max: number;
  onChange: (next: string[]) => void;
}) {
  const [entry, setEntry] = useState('');

  function add() {
    const value = entry.trim();
    if (!value || values.includes(value) || values.length >= max) return;
    onChange([...values, value]);
    setEntry('');
  }

  return (
    <div>
      <div className="flex flex-wrap gap-1.5">
        {values.map((value) => (
          <span
            key={value}
            className="inline-flex items-center gap-1.5 rounded-full bg-accent/10 px-2.5 py-0.5 text-xs font-medium text-accent"
          >
            {value}
            <button
              type="button"
              onClick={() => onChange(values.filter((v) => v !== value))}
              aria-label={`Remove ${value}`}
              className="text-accent/70 hover:text-danger"
            >
              ×
            </button>
          </span>
        ))}
        {values.length === 0 ? <span className="text-xs text-muted">None</span> : null}
      </div>
      {values.length < max ? (
        <div className="mt-2 flex gap-2">
          <input
            type="text"
            value={entry}
            onChange={(e) => setEntry(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                add();
              }
            }}
            placeholder="Add one"
            className={cx(inputClass, 'flex-1')}
          />
          <button
            type="button"
            onClick={add}
            className="shrink-0 rounded-lg border border-border px-3 text-xs font-medium hover:bg-background"
          >
            Add
          </button>
        </div>
      ) : (
        <p className="mt-1 text-xs text-muted">{max} maximum.</p>
      )}
    </div>
  );
}
