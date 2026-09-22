'use client';

import { useEffect, useRef, useState } from 'react';
import { cx } from '@/components/ui';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import type { CoachPlan, SessionFeedback } from '@/lib/types';
import { submitAnswer, pauseSession, endSession } from './actions';

type Line = { who: 'interviewer' | 'you'; text: string };

const countWords = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;
const mmss = (secs: number) => `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;

export function SessionView({
  sessionId,
  plan,
  firstInterviewerText,
  onComplete,
}: {
  sessionId: string;
  plan: CoachPlan;
  firstInterviewerText: string;
  onComplete: (feedback: SessionFeedback, answers: Record<string, string>) => void;
}) {
  const total = plan.questions.length;
  const [transcript, setTranscript] = useState<Line[]>([{ who: 'interviewer', text: firstInterviewerText }]);
  const [currentLine, setCurrentLine] = useState(firstInterviewerText);
  const [questionsAsked, setQuestionsAsked] = useState(1);
  const [currentQuestionId, setCurrentQuestionId] = useState<string | null>(plan.questions[0]?.id ?? null);
  const [answer, setAnswer] = useState('');
  const [pending, setPending] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showTranscript, setShowTranscript] = useState(false);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [pauseLeft, setPauseLeft] = useState<number | null>(null);
  const [elapsed, setElapsed] = useState(0);

  const answers = useRef<Record<string, string>>({});
  const startedAt = useRef(Date.now());

  useEffect(() => {
    const t = setInterval(() => setElapsed(Math.floor((Date.now() - startedAt.current) / 1000)), 1000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (pauseLeft === null) return;
    if (pauseLeft <= 0) {
      setPauseLeft(null);
      return;
    }
    const t = setTimeout(() => setPauseLeft(pauseLeft - 1), 1000);
    return () => clearTimeout(t);
  }, [pauseLeft]);

  async function finish() {
    setFinishing(true);
    const res = await endSession(sessionId);
    setFinishing(false);
    if ('error' in res) {
      setError(res.error);
      return;
    }
    onComplete(res.feedback, answers.current);
  }

  async function send() {
    const a = answer.trim();
    if (!a || pending || finishing) return;
    setError(null);
    if (currentQuestionId && !answers.current[currentQuestionId]) answers.current[currentQuestionId] = a;
    setTranscript((prev) => [...prev, { who: 'you', text: a }]);
    setAnswer('');
    setPending(true);

    const res = await submitAnswer(sessionId, a);
    if ('error' in res) {
      setError(res.error);
      setPending(false);
      return;
    }
    if (res.done) {
      setPending(false);
      await finish();
      return;
    }
    const it = res.interviewerTurn;
    if (it) {
      setTranscript((prev) => [...prev, { who: 'interviewer', text: it.text }]);
      setCurrentLine(it.text);
      if (it.kind === 'question') {
        setQuestionsAsked((q) => q + 1);
        setCurrentQuestionId(it.question_id);
      }
    }
    setPending(false);
  }

  const words = countWords(answer);
  const prior = transcript.slice(0, -1);

  if (finishing) {
    return (
      <div className="flex flex-col items-center justify-center rounded-2xl border border-border bg-surface py-20 text-center">
        <div className="mb-3 h-6 w-6 animate-[wspin_.8s_linear_infinite] rounded-full border-[3px] border-border border-t-accent" />
        <p className="text-sm text-muted">Putting your feedback together…</p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between text-[12px] text-muted">
        <span>
          Question {Math.min(questionsAsked, total)} of {total}
        </span>
        <span className="tabular-nums">{mmss(elapsed)}</span>
      </div>

      <div className="rounded-2xl border border-border bg-surface p-6">
        <p className="text-[17px] font-semibold leading-snug text-foreground">{currentLine}</p>

        {prior.length > 0 && (
          <div className="mt-4">
            <button
              type="button"
              onClick={() => setShowTranscript((s) => !s)}
              className="text-[12px] font-medium text-accent hover:underline"
            >
              {showTranscript ? 'Hide transcript' : 'Show transcript'}
            </button>
            {showTranscript && (
              <div className="mt-3 space-y-2 border-t border-border pt-3">
                {prior.map((l, i) => (
                  <p key={i} className="text-[13px] leading-relaxed">
                    <span className={cx('font-semibold', l.who === 'you' ? 'text-foreground' : 'text-muted')}>
                      {l.who === 'you' ? 'You' : 'Interviewer'}:{' '}
                    </span>
                    <span className="text-ink-2">{l.text}</span>
                  </p>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {error && (
        <p className="rounded-xl border border-danger/30 bg-bad-bg px-4 py-3 text-sm text-danger">{error}</p>
      )}

      <div className="rounded-2xl border border-border bg-surface p-4">
        <textarea
          value={answer}
          onChange={(e) => setAnswer(e.target.value)}
          rows={5}
          placeholder="Answer out loud in your head, then type it the way you would say it."
          disabled={pending}
          className="w-full resize-y rounded-lg border border-border bg-background px-3 py-2 text-sm outline-none focus-visible:border-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-60"
        />
        <div className="mt-2 flex items-center justify-between">
          <span className={cx('text-[12px] tabular-nums', words > 200 ? 'text-warning-ink' : 'text-muted')}>
            {words} words{words > 200 ? ' · long — the short version usually lands better' : ''}
          </span>
          {pending && <span className="text-[12px] text-muted">Interviewer is thinking…</span>}
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={send}
            disabled={pending || answer.trim() === ''}
            className="rounded-xl bg-[linear-gradient(180deg,var(--accent-strong),var(--accent-dark))] px-5 py-2 text-sm font-bold text-accent-fg shadow-sm transition duration-120 hover:brightness-105 active:translate-y-px disabled:opacity-60 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
          >
            Send
          </button>
          <button
            type="button"
            onClick={() => {
              if (pauseLeft === null) {
                setPauseLeft(30);
                void pauseSession(sessionId);
              }
            }}
            disabled={pending || pauseLeft !== null}
            className="rounded-xl border border-border bg-surface px-4 py-2 text-[13px] font-semibold text-foreground transition hover:bg-background disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
          >
            {pauseLeft !== null ? `Take your time… ${pauseLeft}s` : 'Give me a moment'}
          </button>
          <button
            type="button"
            onClick={() => setConfirmEnd(true)}
            disabled={pending}
            className="ml-auto rounded-xl border border-danger/35 bg-transparent px-4 py-2 text-[13px] font-semibold text-danger transition hover:bg-bad-bg disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
          >
            End practice
          </button>
        </div>
      </div>

      <ConfirmDialog
        open={confirmEnd}
        title="End this practice session?"
        body="We will score what you have answered so far and show your feedback."
        confirmLabel="End and see feedback"
        cancelLabel="Keep going"
        tone="primary"
        onConfirm={() => {
          setConfirmEnd(false);
          void finish();
        }}
        onCancel={() => setConfirmEnd(false)}
      />
    </div>
  );
}
