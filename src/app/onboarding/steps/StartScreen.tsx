'use client';

import { useState } from 'react';
import { LiveBar, LivePanel } from '../LivePanel';
import { Dropzone } from '../components/Dropzone';
import {
  BrandHeader,
  ContentColumn,
  FooterRow,
  OnboardingCard,
  PrimaryButton,
  ScreenBody,
  ScreenTitle,
} from '../components/chrome';

/**
 * Screen 01 — Start. "Let's not make you type your own résumé."
 *
 * A résumé is the fastest way in (it fills the next screen for you), so it
 * leads: a file, or pasted text, and Continue waits for one of them. Not
 * having one to hand is an equal choice, not a footnote: until 2026-11-25 it
 * was a small text link, and every signup that stalled in onboarding stopped
 * on this screen without a résumé. "Answer a few questions instead" goes to
 * screen 03 empty, and Home and the feed ask for the résumé later
 * (AddResumeCard).
 *
 * The panel has no count yet — there is nothing to count until we've parsed
 * something — so it shows the em-dash placeholder and the index size instead.
 * That figure is a real count of open roles, queried server-side; the
 * prototype's "98,400" was a stand-in.
 */
export function StartScreen({
  indexSize,
  onContinue,
  onTypeItMyself,
}: {
  indexSize: number;
  onContinue: (input: { file: File | null; pastedText: string }) => void;
  onTypeItMyself: () => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [pastedText, setPastedText] = useState('');

  const trimmedText = pastedText.trim();
  const hasInput = file !== null || trimmedText.length > 0;

  function submit() {
    if (!hasInput) return;
    onContinue({ file, pastedText: trimmedText });
  }

  return (
    <OnboardingCard>
      <ContentColumn>
        <BrandHeader note="Step 1 of 6 · about 90 seconds" shortNote="Step 1 of 6" />

        <div className="wv-enter">
          <ScreenTitle size={40}>Let&rsquo;s not make you type your own r&eacute;sum&eacute;.</ScreenTitle>
          <ScreenBody>
            Drop the file and we&rsquo;ll pull out your titles, seniority, industries and location.
            You confirm what we got, and that&rsquo;s the whole first step.
          </ScreenBody>
        </div>

        <div className="mt-6">
          <Dropzone file={file} onSelect={setFile} />
        </div>

        <div className="my-5 flex items-center gap-3">
          <span className="h-px flex-1" style={{ background: 'var(--wv-line)' }} />
          <span className="text-[12px] text-[rgba(42,35,32,.45)]">or</span>
          <span className="h-px flex-1" style={{ background: 'var(--wv-line)' }} />
        </div>

        {/* Was a LinkedIn URL import. LinkedIn profile access requires their
            Partner Program (job matching is not an approved use case) and
            scraping breaches their terms, so that row could only ever dead-end.
            Pasting the résumé text serves the same intent — a way in without a
            file to hand — and runs through the same parser as an upload. */}
        <div
          className="flex items-start gap-[10px] rounded-xl bg-[var(--wv-surface)] px-4 py-[13px] transition-colors duration-150 focus-within:border-[var(--wv-accent-strong)]"
          style={{ border: '1px solid var(--wv-line-strong)' }}
        >
          <textarea
            value={pastedText}
            onChange={(e) => setPastedText(e.target.value)}
            onKeyDown={(e) => {
              // Enter submits; Shift+Enter keeps its usual newline, since this
              // is a textarea people will paste multi-line text into.
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                submit();
              }
            }}
            rows={pastedText ? 4 : 1}
            placeholder="Paste your résumé text"
            aria-label="Résumé text"
            className="min-w-0 flex-1 resize-none bg-transparent text-[15px] leading-[1.5] text-[var(--wv-ink)] outline-none placeholder:text-[rgba(42,35,32,.45)]"
          />
          <button
            type="button"
            onClick={submit}
            disabled={trimmedText.length === 0}
            className="shrink-0 pt-0.5 text-[13.5px] font-bold text-[var(--wv-accent-strong)] transition-opacity disabled:opacity-40"
          >
            Use
          </button>
        </div>

        {/* The other way in, as big as the paste box above it: on a phone, or
            with no résumé to hand, this is the path, not a fallback. */}
        <div className="mt-6 pt-5" style={{ borderTop: '1px solid var(--wv-line)' }}>
          <button
            type="button"
            onClick={onTypeItMyself}
            className="block w-full rounded-xl bg-[var(--wv-surface)] px-4 py-[13px] text-left transition-colors duration-150 hover:border-[var(--wv-accent-strong)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--wv-accent-strong)]"
            style={{ border: '1px solid var(--wv-line-strong)' }}
          >
            <span className="block text-[15px] font-semibold text-[var(--wv-ink)]">
              No r&eacute;sum&eacute; handy? Answer a few questions instead
            </span>
            <span className="mt-[2px] block text-[13px] leading-[1.5] text-[var(--wv-muted)]">
              About two minutes. Add your r&eacute;sum&eacute; any time after for sharper matches.
            </span>
          </button>
        </div>

        <FooterRow>
          <PrimaryButton className="ml-auto" disabled={!hasInput} onClick={submit}>
            Continue
          </PrimaryButton>
        </FooterRow>
      </ContentColumn>

      <LivePanel
        count={null}
        progress={0}
        health={
          <>
            Weavio is watching{' '}
            <b className="font-bold text-[var(--wv-ink)]">
              {indexSize > 0 ? indexSize.toLocaleString() : '—'}
            </b>{' '}
            open roles. Your r&eacute;sum&eacute; is what turns that into a shortlist.
          </>
        }
        stats={[
          { label: 'Remote', value: null },
          { label: 'Posting pay', value: null },
          { label: 'Strong fits', value: null },
        ]}
      />

      <LiveBar
        count={null}
        summary={
          <>
            {indexSize > 0 ? indexSize.toLocaleString() : '—'} open roles
            <br />
            Add a r&eacute;sum&eacute; to narrow them
          </>
        }
        actions={
          <PrimaryButton className="flex-1" disabled={!hasInput} onClick={submit}>
            Continue
          </PrimaryButton>
        }
      />
    </OnboardingCard>
  );
}
