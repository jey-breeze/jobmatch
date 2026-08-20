'use client';

import { useCallback, useState, useTransition } from 'react';
import type { ResumeSignal } from '@/lib/types';
import { uploadResume } from '../actions';
import { StartScreen } from './steps/StartScreen';
import { ParsingScreen } from './steps/ParsingScreen';
import { ParseFailedScreen } from './steps/ParseFailedScreen';

/**
 * The wizard shell. Owns which screen is showing and the answers collected so
 * far; each screen is a presentational component fed from here.
 *
 * Screens 03–07 are not built yet. The state shape mirrors the handoff's
 * `State` block so they slot in without reshaping it.
 */

type Screen = 'start' | 'parsing' | 'parse-failed' | 'confirm';

export interface FlowState {
  resumeFile: File | null;
  linkedinUrl: string;
  signal: ResumeSignal | null;
  /** Which values came from the résumé — drives the ✦ marker on screen 03. */
  resumeSourced: string[];
}

const EMPTY: FlowState = {
  resumeFile: null,
  linkedinUrl: '',
  signal: null,
  resumeSourced: [],
};

export function OnboardingFlow({ indexSize }: { indexSize: number }) {
  const [screen, setScreen] = useState<Screen>('start');
  const [state, setState] = useState<FlowState>(EMPTY);
  const [fileName, setFileName] = useState('your résumé');
  const [failure, setFailure] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  /**
   * Everything the résumé gave us, as flat chip values. Screen 03 marks these
   * with ✦, so it is recorded at extraction time rather than re-derived later
   * — once the user edits their answers, provenance can no longer be inferred.
   */
  function sourcedValues(signal: ResumeSignal): string[] {
    return [
      ...signal.titles,
      ...(signal.seniority ? [signal.seniority] : []),
      ...(signal.location ? [signal.location] : []),
      ...signal.industries,
    ];
  }

  function handleContinue({ file, linkedinUrl }: { file: File | null; linkedinUrl: string }) {
    setState((s) => ({ ...s, resumeFile: file, linkedinUrl }));
    setFailure(null);

    if (!file) {
      // LinkedIn import is not wired yet — that lands with screen 03's
      // confirmation data. Say so rather than pretending to parse.
      setFailure('LinkedIn import is not connected yet.');
      setScreen('parse-failed');
      return;
    }

    setFileName(file.name);
    setScreen('parsing');

    startTransition(async () => {
      const form = new FormData();
      form.set('resume', file);
      const result = await uploadResume(form);

      if (!result.ok) {
        setFailure(result.error);
        setScreen('parse-failed');
        return;
      }

      if (!result.signal) {
        setFailure(
          result.warning ??
            "It looks like a scan, so there's no text for us to read.",
        );
        setScreen('parse-failed');
        return;
      }

      setState((s) => ({
        ...s,
        signal: result.signal ?? null,
        resumeSourced: result.signal ? sourcedValues(result.signal) : [],
      }));
    });
  }

  // Screen 02 decides when to advance: it waits for both the parse and its own
  // reveal animation, so a fast parse never truncates the sequence.
  const handleParsed = useCallback(() => setScreen('confirm'), []);

  if (screen === 'start') {
    return (
      <StartScreen
        indexSize={indexSize}
        onContinue={handleContinue}
        onTypeItMyself={() => setScreen('confirm')}
      />
    );
  }

  if (screen === 'parsing') {
    return (
      <ParsingScreen
        fileName={fileName}
        signal={state.signal}
        failed={failure !== null}
        onDone={handleParsed}
      />
    );
  }

  if (screen === 'parse-failed') {
    return (
      <ParseFailedScreen
        reason={failure ?? 'We could not read that file.'}
        onRetryFile={() => {
          setState(EMPTY);
          setFailure(null);
          setScreen('start');
        }}
        onUseLinkedIn={() => {
          setState(EMPTY);
          setFailure(null);
          setScreen('start');
        }}
        onAnswerQuestions={() => setScreen('confirm')}
      />
    );
  }

  // Placeholder until screen 03 lands, so the flow is reviewable end-to-end
  // without pretending the rest exists.
  return (
    <div className="wv-onb mx-auto max-w-[1000px] rounded-2xl p-10 text-center">
      <p className="text-[15px] text-[var(--wv-muted)]">
        Screen 03 (Confirm) is not built yet.
      </p>
      {state.signal ? (
        <pre className="mx-auto mt-4 max-w-[600px] overflow-x-auto rounded-xl bg-[var(--wv-surface)] p-4 text-left font-mono text-[12px] text-[var(--wv-ink)]">
          {JSON.stringify(state.signal, null, 2)}
        </pre>
      ) : null}
      <button
        type="button"
        onClick={() => {
          setState(EMPTY);
          setScreen('start');
        }}
        className="mt-4 text-[14px] font-medium text-[var(--wv-accent-strong)] underline"
      >
        Start over
      </button>
    </div>
  );
}
