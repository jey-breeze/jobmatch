'use client';

import { useState, useTransition } from 'react';
import Link from 'next/link';
import { Alert } from '@/components/ui';
import { ZoneBubble } from '@/components/ZoneBubble';
import { SaveBar } from '@/components/form/SaveBar';
import { ToggleChip } from '@/components/form/ToggleChip';
import type { ApplicationProfile } from '@/lib/application-profile';
import { saveApplicationProfile } from './actions';

type TextKey = {
  [K in keyof ApplicationProfile]: ApplicationProfile[K] extends string | null ? K : never;
}[keyof ApplicationProfile];
type AnswerKey = 'work_authorized' | 'needs_sponsorship' | 'willing_to_relocate';

/**
 * The details applications ask for. A draft (nothing saved yet) arrives
 * pre-filled from the account and the résumé, and says so, so saving it is a
 * deliberate check rather than a surprise.
 */
export function ApplicationProfileForm({
  initial,
  isDraft,
  sponsorshipDealbreakerOn = false,
}: {
  initial: ApplicationProfile;
  isDraft: boolean;
  /** Whether "No visa sponsorship" is already on in Settings → Profile. */
  sponsorshipDealbreakerOn?: boolean;
}) {
  const [saved, setSaved] = useState(initial);
  const [draft, setDraft] = useState(initial);
  const [draftUnsaved, setDraftUnsaved] = useState(isDraft);
  const [message, setMessage] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const [isPending, startTransition] = useTransition();

  const dirty = draftUnsaved || JSON.stringify(draft) !== JSON.stringify(saved);

  function setText(key: TextKey, value: string) {
    setDraft((d) => ({ ...d, [key]: value === '' ? null : value }));
    setMessage(null);
  }

  function setAnswer(key: AnswerKey, value: boolean | null) {
    setDraft((d) => ({ ...d, [key]: value }));
    setMessage(null);
  }

  function save() {
    setMessage(null);
    startTransition(async () => {
      const res = await saveApplicationProfile(draft);
      if (res.error) {
        setMessage({ tone: 'error', text: res.error });
        return;
      }
      setSaved(draft);
      setDraftUnsaved(false);
      setMessage({ tone: 'success', text: 'Saved. The extension will use these on application forms.' });
    });
  }

  const field = (key: TextKey, label: string, opts: { type?: string; placeholder?: string; autoComplete?: string } = {}) => (
    <label className="block">
      <span className="mb-1 block text-[12.5px] font-semibold">{label}</span>
      <input
        type={opts.type ?? 'text'}
        value={draft[key] ?? ''}
        placeholder={opts.placeholder}
        autoComplete={opts.autoComplete}
        onChange={(e) => setText(key, e.target.value)}
        className={inputClass}
      />
    </label>
  );

  const answer = (key: AnswerKey, question: string) => (
    <div>
      <p className="m-0 mb-1.5 text-[12.5px] font-semibold">{question}</p>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label={question}>
        <ToggleChip label="Yes" pressed={draft[key] === true} onToggle={() => setAnswer(key, draft[key] === true ? null : true)} />
        <ToggleChip label="No" pressed={draft[key] === false} onToggle={() => setAnswer(key, draft[key] === false ? null : false)} />
      </div>
    </div>
  );

  return (
    <div className="space-y-3.5 pb-24">
      {isDraft && draftUnsaved ? (
        <Alert tone="info">
          We filled this in from your profile and résumé. Check it, then save; the extension only uses
          what you&rsquo;ve saved.
        </Alert>
      ) : null}

      <ZoneBubble label="About you">
        <Card>
          <Grid>
            {field('first_name', 'First name', { autoComplete: 'given-name' })}
            {field('last_name', 'Last name', { autoComplete: 'family-name' })}
            {field('preferred_name', 'Preferred name', { placeholder: 'If different' })}
            {field('pronouns', 'Pronouns', { placeholder: 'Optional' })}
          </Grid>
        </Card>
      </ZoneBubble>

      <ZoneBubble label="Contact">
        <Card>
          <Grid>
            {field('email', 'Email', { type: 'email', autoComplete: 'email' })}
            {field('phone', 'Phone', { type: 'tel', autoComplete: 'tel' })}
          </Grid>
        </Card>
      </ZoneBubble>

      <ZoneBubble label="Where you live">
        <Card>
          <Grid>
            {field('city', 'City', { autoComplete: 'address-level2' })}
            {field('region', 'State or region', { autoComplete: 'address-level1' })}
            {field('country', 'Country', { autoComplete: 'country-name' })}
            {field('postal_code', 'ZIP or postal code', { autoComplete: 'postal-code' })}
          </Grid>
        </Card>
      </ZoneBubble>

      <ZoneBubble label="Links">
        <Card>
          <Grid>
            {field('linkedin_url', 'LinkedIn', { placeholder: 'linkedin.com/in/you' })}
            {field('github_url', 'GitHub', { placeholder: 'Optional' })}
            {field('portfolio_url', 'Portfolio', { placeholder: 'Optional' })}
            {field('website_url', 'Website', { placeholder: 'Optional' })}
          </Grid>
        </Card>
      </ZoneBubble>

      <ZoneBubble label="Work eligibility">
        <Card>
          <div className="space-y-3">
            {answer('work_authorized', 'Are you legally authorized to work in the country of the jobs you apply to?')}
            {answer('needs_sponsorship', 'Will you now or in the future need visa sponsorship?')}
            {draft.needs_sponsorship === true ? (
              <p className="m-0 rounded-[9px] border border-border bg-background px-3 py-2 text-[12px] leading-[1.5] text-muted">
                Each job card in your feed will show whether the posting offers sponsorship, refuses it,
                or doesn&rsquo;t say.
                {sponsorshipDealbreakerOn ? null : (
                  <>
                    {' '}To push down jobs that say they don&rsquo;t sponsor, turn on the{' '}
                    <Link href="/settings/profile" className="font-semibold text-accent-dark hover:underline">
                      &ldquo;No visa sponsorship&rdquo; deal-breaker
                    </Link>
                    .
                  </>
                )}
              </p>
            ) : null}
            {answer('willing_to_relocate', 'Are you willing to relocate?')}
          </div>
          <p className="m-0 mt-3 text-[11.5px] text-muted">
            Leave a question unanswered and the extension leaves it on the form for you.
          </p>
        </Card>
      </ZoneBubble>

      <ZoneBubble label="Voluntary self-identification" quiet>
        <Card>
          <label className="flex items-start gap-2.5">
            <input
              type="checkbox"
              checked={draft.eeo_decline}
              onChange={(e) => {
                setDraft((d) => ({ ...d, eeo_decline: e.target.checked }));
                setMessage(null);
              }}
              className="mt-0.5 h-4 w-4 accent-accent"
            />
            <span className="text-[13px]">
              Choose &ldquo;I don&rsquo;t wish to answer&rdquo; on gender, race, veteran and disability questions.
              <span className="mt-1 block text-[11.5px] text-muted">
                Weavio never stores your answers to these. Leave this off to answer them yourself on each form.
              </span>
            </span>
          </label>
        </Card>
      </ZoneBubble>

      {message ? <Alert tone={message.tone}>{message.text}</Alert> : null}

      <SaveBar
        visible={dirty}
        pending={isPending}
        note={null}
        saveLabel={{ idle: 'Save', pending: 'Saving…' }}
        onDiscard={() => {
          setDraft(saved);
          setMessage(null);
        }}
        onSave={save}
      />
    </div>
  );
}

const inputClass =
  'w-full rounded-[9px] border border-border bg-surface px-2.5 py-1.5 text-sm outline-none transition focus:border-accent';

function Card({ children }: { children: React.ReactNode }) {
  return (
    <div className="rounded-[11px] border border-border bg-surface px-[15px] py-[13px] shadow-[0_1px_2px_rgba(60,40,20,.05)]">
      {children}
    </div>
  );
}

function Grid({ children }: { children: React.ReactNode }) {
  return <div className="grid gap-2.5 sm:grid-cols-2">{children}</div>;
}
