'use client';

import { useState, useTransition } from 'react';
import { Alert, cx } from '@/components/ui';
import { ZoneBubble } from '@/components/ZoneBubble';
import { Chipbox } from '@/components/form/Chipbox';
import { SaveBar } from '@/components/form/SaveBar';
import { EDUCATION_LABELS, EDUCATION_LEVELS } from '@/lib/education';
import { SENIORITY_LABELS, SENIORITY_LEVELS, type ResumeSignal } from '@/lib/types';
import { provenanceFor, type EditableField, type ResumeOverrides } from '@/lib/resume/signal-merge';
import { saveResumeOverrides } from './actions';
import { YearsByField } from './YearsByField';

const SKILLS_CAP = 15;

/**
 * What the parser read, and the way to correct it.
 *
 * Editable rather than read-only on purpose: these values decide whether a job
 * card says met or unmet, so a page that shows you the parse is wrong and
 * offers nothing but "re-upload and hope" is a diagnosis without a treatment.
 *
 * Fields you have corrected keep a quiet `reset`. It is not decoration: your
 * corrections survive a re-upload, so after uploading a new resume a corrected
 * field still shows your value rather than what the new file says. Without a
 * way back, that reads as the parser being broken and the natural response is
 * to upload again, which changes nothing.
 */
export function CandidateProfileForm({
  parsed,
  overrides,
}: {
  parsed: ResumeSignal;
  overrides: ResumeOverrides;
}) {
  const saved = { ...parsed, ...overrides };
  const [draft, setDraft] = useState<ResumeSignal>(saved);
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<EditableField, string>>>({});
  const [message, setMessage] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const [isPending, startTransition] = useTransition();

  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  /** Differs from the parse, so there is something to reset to. */
  const corrected = (field: EditableField) => !same(draft[field], parsed[field]);
  /** Differs from what is stored, so there is something to save. */
  const dirty = (Object.keys(parsed) as EditableField[]).some(
    (f) => f in draft && !same(draft[f], saved[f]),
  );

  function set<K extends EditableField>(field: K, value: ResumeSignal[K]) {
    setDraft((d) => ({ ...d, [field]: value }));
    setMessage(null);
  }

  function save() {
    setMessage(null);
    setFieldErrors({});
    startTransition(async () => {
      // Only the diff from the parse is stored, so a later re-upload that gets
      // a field right on its own is not shadowed by a correction agreeing.
      const diff: ResumeOverrides = {};
      for (const field of Object.keys(parsed) as EditableField[]) {
        if (field in draft && corrected(field)) Object.assign(diff, { [field]: draft[field] });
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

  return (
    <div className="space-y-3.5 pb-24">
      <ZoneBubble label="Experience">
        <div className="grid gap-2.5 sm:grid-cols-2">
          <FieldCard
            label="Years of experience"
            field="years_experience"
            value={draft.years_experience}
            corrected={corrected('years_experience')}
            error={fieldErrors.years_experience}
            onReset={() => set('years_experience', parsed.years_experience)}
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
          </FieldCard>

          <FieldCard
            label="Degree"
            field="education_level"
            value={draft.education_level}
            corrected={corrected('education_level')}
            error={fieldErrors.education_level}
            onReset={() => set('education_level', parsed.education_level)}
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
          </FieldCard>
        </div>
      </ZoneBubble>

      <YearsByField
        areas={draft.experience_areas}
        totalYears={draft.years_experience}
        onChange={(next) => set('experience_areas', next)}
      />
      {fieldErrors.experience_areas ? (
        <p className="m-0 text-[11.5px] text-danger">{fieldErrors.experience_areas}</p>
      ) : null}

      <ZoneBubble label="Level and location">
        <div className="grid gap-2.5 sm:grid-cols-2">
          <FieldCard
            label="Level"
            field="seniority"
            value={draft.seniority}
            corrected={corrected('seniority')}
            error={fieldErrors.seniority}
            onReset={() => set('seniority', parsed.seniority)}
          >
            <select
              value={draft.seniority ?? ''}
              onChange={(e) =>
                set('seniority', (e.target.value || null) as ResumeSignal['seniority'])
              }
              className={inputClass}
            >
              <option value="">Not stated</option>
              {SENIORITY_LEVELS.map((level) => (
                <option key={level} value={level}>
                  {SENIORITY_LABELS[level]}
                </option>
              ))}
            </select>
          </FieldCard>

          <FieldCard
            label="Location"
            field="location"
            value={draft.location}
            corrected={corrected('location')}
            error={fieldErrors.location}
            onReset={() => set('location', parsed.location)}
          >
            <input
              type="text"
              value={draft.location ?? ''}
              placeholder="e.g. Denver, CO"
              onChange={(e) => set('location', e.target.value.trim() || null)}
              className={inputClass}
            />
          </FieldCard>
        </div>
      </ZoneBubble>

      <ZoneBubble label="Titles and skills">
        <FieldCard
          label="Titles you've held"
          field="titles"
          value={draft.titles}
          corrected={corrected('titles')}
          error={fieldErrors.titles}
          onReset={() => set('titles', parsed.titles)}
          hint="Most recent first · these are what you've done — the titles you're hunting for live in Profile"
        >
          <Chipbox
            values={draft.titles}
            max={8}
            ariaLabel="Add a title you've held"
            hint="what you've done"
            onChange={(v: string[]) => set('titles', v)}
          />
        </FieldCard>

        <FieldCard
          label="Skills"
          field="skills"
          value={draft.skills}
          corrected={corrected('skills')}
          error={fieldErrors.skills}
          onReset={() => set('skills', parsed.skills)}
        >
          <Chipbox
            values={draft.skills}
            max={SKILLS_CAP}
            ariaLabel="Add a skill"
            hint="jobs mentioning these score higher on Skills"
            onChange={(v: string[]) => set('skills', v)}
          />
        </FieldCard>

        <FieldCard
          label="Industries"
          field="industries"
          value={draft.industries}
          corrected={corrected('industries')}
          error={fieldErrors.industries}
          onReset={() => set('industries', parsed.industries)}
        >
          <Chipbox
            values={draft.industries}
            max={8}
            ariaLabel="Add an industry"
            hint="inferred from your employers"
            onChange={(v: string[]) => set('industries', v)}
          />
        </FieldCard>
      </ZoneBubble>

      {message ? <Alert tone={message.tone}>{message.text}</Alert> : null}

      <SaveBar
        visible={dirty}
        pending={isPending}
        onDiscard={() => {
          setDraft(saved);
          setFieldErrors({});
          setMessage(null);
        }}
        onSave={save}
      />
    </div>
  );
}

const inputClass =
  'w-full rounded-[9px] border border-border bg-surface px-2.5 py-1.5 text-sm outline-none transition focus:border-accent';

/** One labelled control on a white card, with its provenance line underneath. */
function FieldCard({
  label,
  field,
  value,
  corrected,
  error,
  onReset,
  hint,
  children,
}: {
  label: string;
  field: EditableField;
  value: unknown;
  corrected: boolean;
  error?: string;
  onReset: () => void;
  /** Overrides the provenance line where a field needs more than its source. */
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="rounded-[11px] border border-border bg-surface px-[15px] py-[13px] shadow-[0_1px_2px_rgba(60,40,20,.05)]">
      <div className="mb-[7px] flex items-baseline gap-2">
        <label className="min-w-0 flex-1 text-[13px] font-semibold">{label}</label>
        {corrected ? (
          <button
            type="button"
            onClick={onReset}
            className={cx(
              'shrink-0 rounded-[3px] text-[11.5px] font-medium text-accent-dark underline transition hover:no-underline',
              'focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent',
            )}
          >
            reset
          </button>
        ) : null}
      </div>
      {children}
      <p className={cx('m-0 mt-[7px] text-[11.5px]', error ? 'text-danger' : 'text-muted')}>
        {error ?? hint ?? provenanceFor(field, value)}
      </p>
    </div>
  );
}
