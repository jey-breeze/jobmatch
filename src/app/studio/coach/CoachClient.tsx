'use client';

import { useState, useTransition } from 'react';
import Link from 'next/link';
import { cx } from '@/components/ui';
import type { CoachMode, CoachPlan, SessionFeedback } from '@/lib/types';
import type { EntitlementStatus } from '@/lib/entitlements/status';
import { startSession } from './actions';
import { PreSession } from './PreSession';
import { SessionView } from './SessionView';
import { FeedbackView } from './FeedbackView';
import { MeterWall } from './MeterWall';

export interface CoachJob {
  jobId: string;
  applicationId: string | null;
  title: string;
  company: string;
  location: string | null;
  score: number | null;
  synopsis: string | null;
}

function scoreClass(score: number) {
  if (score >= 70) return 'text-success';
  if (score >= 50) return 'text-warning-ink';
  return 'text-danger';
}
function scoreBg(score: number) {
  if (score >= 70) return 'bg-ok-bg border-success/30';
  if (score >= 50) return 'bg-warn-bg border-warn-line';
  return 'bg-bad-bg border-bad-line';
}

/** `job` null is general practice: no job, questions from the resume. */
export function CoachClient({
  job,
  status,
  drillRemaining,
  priorSessionCount,
  voiceEnabled,
}: {
  job: CoachJob | null;
  status: EntitlementStatus;
  drillRemaining: number;
  priorSessionCount: number;
  voiceEnabled: boolean;
}) {
  const [phase, setPhase] = useState<'pre' | 'session' | 'feedback'>('pre');
  const [limit, setLimit] = useState<EntitlementStatus | null>(null);
  const [session, setSession] = useState<{
    sessionId: string;
    plan: CoachPlan;
    firstText: string;
    firstAudioBase64: string | null;
    mode: CoachMode;
  } | null>(null);
  const [feedback, setFeedback] = useState<{ fb: SessionFeedback; answers: Record<string, string> } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [starting, startStart] = useTransition();

  function begin(kind: 'session' | 'drill', mode: CoachMode) {
    setError(null);
    startStart(async () => {
      const res = await startSession(job?.jobId ?? null, job?.applicationId ?? null, mode, kind);
      if ('error' in res) {
        if (res.error === 'limit' && res.status) {
          setLimit(res.status);
          return;
        }
        setError(res.error);
        return;
      }
      setSession({
        sessionId: res.sessionId,
        plan: res.plan,
        firstText: res.firstTurn.text,
        firstAudioBase64: res.firstTurnAudioBase64,
        mode,
      });
      setPhase('session');
    });
  }

  if (limit) return <MeterWall status={limit} />;

  return (
    <div className="space-y-5">
      {job ? (
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <h1 className="text-xl font-bold leading-tight text-foreground">{job.title}</h1>
            <p className="mt-0.5 text-sm text-muted">
              {job.company}
              {job.location ? ` · ${job.location}` : ''}
            </p>
            {job.synopsis && <p className="mt-2 text-[13px] leading-[1.55] text-ink-2">{job.synopsis}</p>}
          </div>
          {job.score != null && (
            <div className={cx('shrink-0 rounded-full border px-3 py-1 text-sm font-bold tabular-nums', scoreBg(job.score))}>
              <span className={scoreClass(job.score)}>{job.score}</span>
              <span className="font-normal text-muted">/100</span>
            </div>
          )}
        </div>
      ) : (
        <div>
          <h1 className="text-xl font-bold leading-tight text-foreground">General practice</h1>
          <p className="mt-0.5 text-sm text-muted">Interview practice without a specific job in mind.</p>
        </div>
      )}

      {error && <p className="rounded-xl border border-danger/30 bg-bad-bg px-4 py-3 text-sm text-danger">{error}</p>}

      {phase === 'pre' && (
        <PreSession
          status={status}
          drillRemaining={drillRemaining}
          priorSessionCount={priorSessionCount}
          starting={starting}
          voiceEnabled={voiceEnabled}
          general={job === null}
          onStart={begin}
        />
      )}

      {phase === 'session' && session && (
        <SessionView
          sessionId={session.sessionId}
          plan={session.plan}
          firstInterviewerText={session.firstText}
          firstInterviewerAudioBase64={session.firstAudioBase64}
          initialMode={session.mode}
          onComplete={(fb, answers) => {
            setFeedback({ fb, answers });
            setPhase('feedback');
          }}
        />
      )}

      {phase === 'feedback' && session && feedback && (
        <>
          <FeedbackView
            sessionId={session.sessionId}
            plan={session.plan}
            feedback={feedback.fb}
            answers={feedback.answers}
          />
          <p className="text-[12.5px] text-muted">
            <Link href="/tracker" className="font-medium text-accent hover:underline">
              ← Back to tracker
            </Link>
          </p>
        </>
      )}
    </div>
  );
}
