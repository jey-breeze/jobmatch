'use client';

import { useCallback, useState, useTransition } from 'react';
import type { ResumeSignal } from '@/lib/types';
import { saveResumeText, uploadResume } from '../actions';
import { GhostButton, PrimaryButton } from './components/chrome';
import { StartScreen } from './steps/StartScreen';
import { ParsingScreen } from './steps/ParsingScreen';
import { ParseFailedScreen } from './steps/ParseFailedScreen';
import { ConfirmScreen, type ConfirmValue } from './steps/ConfirmScreen';
import { IntentScreen, type IntentValue } from './steps/IntentScreen';
import { TasteScreen, type TasteValue } from './steps/TasteScreen';
import { RefineScreen } from './steps/RefineScreen';
import { DEFAULT_REFINE, type RefineState } from '@/lib/onboarding/refine';
import { saveAnswers } from './actions';
import { completeOnboarding } from '../actions';
import type { MatchCounts } from '@/lib/onboarding/counts';

/**
 * The wizard shell. Owns which screen is showing and the answers collected so
 * far; each screen is a presentational component fed from here.
 *
 * Screens 03–07 are not built yet. The state shape mirrors the handoff's
 * `State` block so they slot in without reshaping it.
 */

type Screen = 'start' | 'parsing' | 'parse-failed' | 'confirm' | 'intent' | 'taste' | 'refine' | 'ready';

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

  // Screen 07 is still to come. Since /onboarding now routes here, this
  // placeholder must be able to FINISH — otherwise the auth gate would bounce
  // an un-onboarded user back to a flow with no exit, forever.
  return (
    <div className="wv-onb mx-auto max-w-[1000px] rounded-2xl p-10 text-center">
      <p className="text-[15px] text-[var(--wv-muted)]">
        Screen 07 (Ready) is still being built.
      </p>
      <p className="mx-auto mt-2 max-w-[46ch] text-[13.5px] text-[var(--wv-muted)]">
        Your answers so far are saved. You can finish now and refine salary, company stage and
        deal-breakers later from Settings.
      </p>
      <div className="mt-5 flex items-center justify-center gap-3">
        <GhostButton onClick={() => setScreen('refine')}>Back</GhostButton>
        <PrimaryButton
          onClick={() => {
            startTransition(async () => {
              await saveAnswers({ step: 7 });
              // Sets onboarding_completed_at and redirects to /feed.
              await completeOnboarding();
            });
          }}
        >
          Finish and see my matches
        </PrimaryButton>
      </div>
    </div>
  );
}
