'use client';

import { useCallback, useEffect, useRef, useState, useTransition } from 'react';
import type { ResumeSignal } from '@/lib/types';
import { saveResumeText, uploadResume } from './actions';
import { StartScreen } from './steps/StartScreen';
import { ParsingScreen } from './steps/ParsingScreen';
import { ParseFailedScreen } from './steps/ParseFailedScreen';
import { ConfirmScreen, type ConfirmValue } from './steps/ConfirmScreen';
import { IntentScreen, type IntentValue } from './steps/IntentScreen';
import { TasteScreen, type TasteValue } from './steps/TasteScreen';
import { RefineScreen } from './steps/RefineScreen';
import { ReadyScreen } from './steps/ReadyScreen';
import { INTENTS } from './steps/IntentScreen';
import { DEFAULT_REFINE, type RefineState } from '@/lib/onboarding/refine';
import { saveAnswers } from './flow-actions';
import type { MatchCounts } from '@/lib/onboarding/counts';
import { finishedStep, SCREEN_STEP, type OnboardingScreen } from '@/lib/onboarding/tracking';
import { useTrack } from '@/lib/analytics/useTrack';

/**
 * The wizard shell. Owns which screen is showing and the answers collected so
 * far; each screen is a presentational component fed from here.
 *
 * Screens 03–07 are not built yet. The state shape mirrors the handoff's
 * `State` block so they slot in without reshaping it.
 */

type Screen = OnboardingScreen;

export interface FlowState {
  resumeFile: File | null;
  pastedText: string;
  signal: ResumeSignal | null;
  /** Which values came from the résumé — drives the ✦ marker on screen 03. */
  resumeSourced: string[];
  confirm: ConfirmValue;
  intent: IntentValue;
  taste: TasteValue;
  refine: RefineState;
}

const EMPTY: FlowState = {
  resumeFile: null,
  pastedText: '',
  signal: null,
  resumeSourced: [],
  confirm: { titles: [], seniority: [], locations: [] },
  // The handoff's default: most people arriving here are actively applying.
  intent: 'applying',
  // Remote + Hybrid on by default, per the handoff.
  taste: { industries: [], workModes: ['remote', 'hybrid'] },
  refine: DEFAULT_REFINE,
};

export function OnboardingFlow({ indexSize }: { indexSize: number }) {
  const [screen, setScreen] = useState<Screen>('start');
  const [state, setState] = useState<FlowState>(EMPTY);
  const [fileName, setFileName] = useState('your résumé');
  const [failure, setFailure] = useState<string | null>(null);
  const [counts, setCounts] = useState<MatchCounts | null>(null);
  const [, startTransition] = useTransition();
  const track = useTrack();

  // Record each screen as it's reached, the one left behind when the person
  // moves forward, and the whole flow's length on reaching Ready (see
  // src/lib/onboarding/tracking.ts). The ref keeps React's dev-mode double
  // effects from recording a screen twice.
  const lastTracked = useRef<Screen | null>(null);
  const startedAt = useRef<number | null>(null);
  useEffect(() => {
    const previous = lastTracked.current;
    if (previous === screen) return;
    lastTracked.current = screen;
    startedAt.current ??= Date.now();
    if (previous) {
      const finished = finishedStep(previous, screen);
      if (finished) track('onboarding_step_completed', { step: finished });
    }
    track('onboarding_step_viewed', { step: SCREEN_STEP[screen] });
    if (screen === 'ready') track('onboarding_completed', { duration_ms: Date.now() - startedAt.current });
  }, [screen, track]);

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

  function handleContinue({ file, pastedText }: { file: File | null; pastedText: string }) {
    setState((s) => ({ ...s, resumeFile: file, pastedText }));
    setFailure(null);
    setFileName(file ? file.name : 'your pasted résumé');
    setScreen('parsing');

    startTransition(async () => {
      let result;
      if (file) {
        const form = new FormData();
        form.set('resume', file);
        result = await uploadResume(form);
      } else {
        result = await saveResumeText(pastedText);
      }

      if (!result.ok) {
        // The reason is a fixed code, never the message: messages can carry
        // a file name.
        track('resume_parse_failed', { reason: file ? 'upload_error' : 'paste_error' });
        setFailure(result.error);
        setScreen('parse-failed');
        return;
      }

      if (!result.signal) {
        track('resume_parse_failed', { reason: 'no_text' });
        setFailure(
          result.warning ??
            "It looks like a scan, so there's no text for us to read.",
        );
        setScreen('parse-failed');
        return;
      }

      const parsed = result.signal ?? null;
      setState((s) => ({
        ...s,
        signal: parsed,
        resumeSourced: parsed ? sourcedValues(parsed) : [],
        // Pre-select everything we read. The screen is a confirmation, not a
        // blank form — the user turns things OFF, they don't start from zero.
        confirm: parsed
          ? {
              titles: parsed.titles,
              seniority: parsed.seniority ? [parsed.seniority] : [],
              locations: parsed.location ? [parsed.location] : [],
            }
          : s.confirm,
        taste: parsed
          ? { ...s.taste, industries: parsed.industries }
          : s.taste,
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
        // In flight until either a signal lands or the parse fails.
        parsing={state.signal === null && failure === null}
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
        onPasteInstead={() => {
          setState(EMPTY);
          setFailure(null);
          setScreen('start');
        }}
        onAnswerQuestions={() => setScreen('confirm')}
      />
    );
  }

  if (screen === 'confirm') {
    return (
      <ConfirmScreen
        signal={state.signal}
        resumeSourced={state.resumeSourced}
        value={state.confirm}
        onChange={(confirm) => setState((s) => ({ ...s, confirm }))}
        onCounts={setCounts}
        onBack={() => setScreen('start')}
        onNext={() => {
          // Persist as the user leaves, so the flow is resumable. A failed
          // save is logged server-side but never traps them on this screen.
          void saveAnswers({
            titles: state.confirm.titles,
            seniority: state.confirm.seniority,
            locations: state.confirm.locations,
            resumeSourced: state.resumeSourced,
            step: 4,
          });
          setScreen('intent');
        }}
      />
    );
  }

  if (screen === 'intent') {
    return (
      <IntentScreen
        value={state.intent}
        counts={counts}
        onChange={(intent) => setState((s) => ({ ...s, intent }))}
        onBack={() => setScreen('confirm')}
        onNext={() => {
          void saveAnswers({ intent: state.intent, step: 5 });
          setScreen('taste');
        }}
      />
    );
  }

  if (screen === 'taste') {
    return (
      <TasteScreen
        signal={state.signal}
        resumeSourced={state.resumeSourced}
        confirmTitles={state.confirm.titles}
        confirmLocations={state.confirm.locations}
        confirmSeniority={state.confirm.seniority}
        value={state.taste}
        onChange={(taste) => setState((s) => ({ ...s, taste }))}
        onBack={() => setScreen('intent')}
        onSkip={() => {
          void saveAnswers({
            industries: state.taste.industries,
            remoteModes: state.taste.workModes,
            step: 7,
          });
          setScreen('ready');
        }}
        onNext={() => {
          void saveAnswers({
            industries: state.taste.industries,
            remoteModes: state.taste.workModes,
            step: 6,
          });
          setScreen('refine');
        }}
      />
    );
  }

  if (screen === 'refine') {
    return (
      <RefineScreen
        signal={state.signal}
        titles={state.confirm.titles}
        locations={state.confirm.locations}
        seniority={state.confirm.seniority}
        industries={state.taste.industries}
        workModes={state.taste.workModes}
        value={state.refine}
        onChange={(refine) => setState((s) => ({ ...s, refine }))}
        onBack={() => setScreen('taste')}
        onNext={() => {
          void saveAnswers({
            // Slider values are in thousands; the columns are in dollars.
            // The target lands in min_salary, which the scorer already treats
            // as a ranking input and never as a filter.
            target: state.refine.target * 1000,
            salaryFloor: state.refine.floor * 1000,
            salaryFloorEnabled: state.refine.floorOn,
            unlistedPay: state.refine.unlisted,
            dealbreakers: state.refine.dealbreakers,
            step: 7,
          });
          setScreen('ready');
        }}
      />
    );
  }

  return (
    <ReadyScreen
      signal={state.signal}
      refine={state.refine}
      titles={state.confirm.titles}
      locations={state.confirm.locations}
      workModes={state.taste.workModes}
      industries={state.taste.industries}
      seniority={state.confirm.seniority}
      intentLabel={INTENTS.find((i) => i.value === state.intent)?.label ?? 'Actively applying'}
    />
  );
}
