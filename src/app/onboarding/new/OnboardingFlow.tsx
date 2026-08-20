'use client';

import { useState } from 'react';
import { StartScreen } from './steps/StartScreen';

/**
 * The wizard shell. Owns which screen is showing and the answers collected so
 * far; each screen is a presentational component fed from here.
 *
 * Screens 02–07 are not built yet — this currently renders 01 and parks the
 * captured input. The state shape mirrors the handoff's `State` block so the
 * remaining screens slot in without reshaping it.
 */

export interface FlowState {
  resumeFile: File | null;
  linkedinUrl: string;
}

export function OnboardingFlow({ indexSize }: { indexSize: number }) {
  const [state, setState] = useState<FlowState>({ resumeFile: null, linkedinUrl: '' });
  const [step, setStep] = useState(1);

  function handleContinue({ file, linkedinUrl }: { file: File | null; linkedinUrl: string }) {
    setState({ resumeFile: file, linkedinUrl });
    setStep(2);
  }

  if (step === 1) {
    return (
      <StartScreen
        indexSize={indexSize}
        onContinue={handleContinue}
        onTypeItMyself={() => setStep(3)}
      />
    );
  }

  // Placeholder until screens 02+ land, so the flow is reviewable end-to-end
  // without pretending the rest exists.
  return (
    <div className="wv-onb mx-auto max-w-[1000px] rounded-2xl p-10 text-center">
      <p className="text-[15px] text-[var(--wv-muted)]">
        Screen {step} is not built yet.{' '}
        {state.resumeFile
          ? `Captured: ${state.resumeFile.name}`
          : state.linkedinUrl
            ? `Captured: ${state.linkedinUrl}`
            : 'No input captured.'}
      </p>
      <button
        type="button"
        onClick={() => setStep(1)}
        className="mt-4 text-[14px] font-medium text-[var(--wv-accent-strong)] underline"
      >
        Back to screen 01
      </button>
    </div>
  );
}
