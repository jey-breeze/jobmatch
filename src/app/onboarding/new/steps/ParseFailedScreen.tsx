'use client';

import { OnboardingCard, ContentColumn, ScreenTitle } from '../components/chrome';

/**
 * Parse-failure edge state.
 *
 * Reached when a PDF has no readable text layer and OCR could not recover it
 * either — so the file is genuinely unreadable, not merely a scan. The screen
 * never blames the user, states what happened in plain terms, and offers three
 * ways forward with the one that always works as the primary.
 *
 * The uploaded file is kept: the résumé row and storage object are already
 * written by the time parsing fails, so coming back to it costs nothing.
 */
export function ParseFailedScreen({
  reason,
  onRetryFile,
  onUseLinkedIn,
  onAnswerQuestions,
}: {
  /** What went wrong, in the user's terms. */
  reason: string;
  onRetryFile: () => void;
  onUseLinkedIn: () => void;
  onAnswerQuestions: () => void;
}) {
  return (
    <OnboardingCard>
      <ContentColumn>
        <div className="mb-[14px] flex items-center gap-[9px]">
          <span className="flex h-[22px] w-[22px] items-center justify-center rounded-md bg-[var(--wv-accent-strong)] text-[13px] font-bold text-white">
            !
          </span>
          <span className="text-[12px] font-bold uppercase tracking-[0.1em] text-[var(--wv-accent-strong)]">
            Parse failed
          </span>
        </div>

        <ScreenTitle>That file didn&rsquo;t give us much.</ScreenTitle>
        <p className="mb-[18px] mt-2 max-w-[52ch] text-[14.5px] leading-[1.55] text-[var(--wv-muted)]">
          {reason} Any of these works just as well:
        </p>

        <div className="flex max-w-[460px] flex-col gap-2">
          <SecondaryAction onClick={onRetryFile}>Try a different file</SecondaryAction>
          <SecondaryAction onClick={onUseLinkedIn}>Import from LinkedIn instead</SecondaryAction>
          <button
            type="button"
            onClick={onAnswerQuestions}
            className="rounded-[11px] bg-[var(--wv-accent-strong)] px-[15px] py-[13px] text-left text-[14.5px] font-bold text-white transition-colors duration-150 hover:bg-[var(--wv-accent-press)]"
          >
            Answer four quick questions
          </button>
        </div>

        <p className="mt-[14px] text-[13px] text-[var(--wv-muted)]">
          We kept your file — nothing to re-upload if you come back to it.
        </p>
      </ContentColumn>
    </OnboardingCard>
  );
}

function SecondaryAction({
  children,
  onClick,
}: {
  children: React.ReactNode;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="rounded-[11px] bg-[var(--wv-surface)] px-[15px] py-[13px] text-left text-[14.5px] font-medium text-[var(--wv-ink)] transition-colors duration-150 hover:border-[var(--wv-accent-strong)]"
      style={{ border: '1px solid rgba(42,35,32,.16)' }}
    >
      {children}
    </button>
  );
}
