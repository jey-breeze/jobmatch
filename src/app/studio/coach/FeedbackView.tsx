'use client';

import { useEffect, useRef, useState } from 'react';
import { cx } from '@/components/ui';
import { useTrack } from '@/lib/analytics/useTrack';
import type { AnswerClass, AnswerFeedback, CoachPlan, DeliveryStats, SessionFeedback } from '@/lib/types';
import { retryAnswer, saveStory } from './actions';

const CLASS_LABEL: Record<AnswerClass, string> = {
  story: 'Specific story',
  pseudo_story: 'General description',
  self_description: 'Claim without an example',
  off_topic: 'Off topic',
  no_answer: 'No answer',
};

function scoreColor(score: number): string {
  if (score >= 70) return 'text-success';
  if (score >= 50) return 'text-warning-ink';
  return 'text-danger';
}

function deliveryLine(d: DeliveryStats): string {
  if (d.totalWords === 0) return 'No spoken answers to measure.';
  const parts = [
    `You gave ${d.totalWords} words`,
    `longest answer ${d.longestAnswerWords}`,
    `about ${Math.round(d.fillerPerHundred)} fillers per hundred words`,
  ];
  if (d.wordsPerMinute) parts.push(`around ${d.wordsPerMinute} words per minute`);
  return parts.join(', ') + '.';
}

function AnswerCard({
  fb,
  question,
  answerText,
  sessionId,
}: {
  fb: AnswerFeedback;
  question: { text: string; targets: string | null; competency: string | null } | undefined;
  answerText: string | undefined;
  sessionId: string;
}) {
  const [showAnswer, setShowAnswer] = useState(false);
  const [retryOpen, setRetryOpen] = useState(false);
  const [retryText, setRetryText] = useState('');
  const [retryClass, setRetryClass] = useState<AnswerClass | null>(null);
  const [retrying, setRetrying] = useState(false);
  const [saved, setSaved] = useState(false);

  async function doRetry() {
    if (retryText.trim() === '' || retrying) return;
    setRetrying(true);
    const res = await retryAnswer(sessionId, fb.questionId, retryText.trim(), true);
    setRetrying(false);
    if (!('error' in res)) setRetryClass(res.classification.class);
  }

  async function doSave() {
    const title = question?.targets ?? question?.text.slice(0, 60) ?? 'Practice story';
    const res = await saveStory(title, answerText ?? '', question?.competency ?? null);
    if (!('error' in res)) setSaved(true);
  }

  return (
    <div className="rounded-2xl border border-border bg-surface p-4">
      <p className="text-[14px] font-semibold text-foreground">{question?.text ?? 'Question'}</p>

      {answerText && (
        <div className="mt-1.5">
          <button type="button" onClick={() => setShowAnswer((s) => !s)} className="text-[12px] text-accent hover:underline">
            {showAnswer ? 'Hide your answer' : 'Show your answer'}
          </button>
          {showAnswer && <p className="mt-1.5 text-[13px] leading-relaxed text-ink-2">{answerText}</p>}
        </div>
      )}

      <div className="mt-3 flex items-center gap-3">
        <span className={cx('text-2xl font-bold tabular-nums', scoreColor(fb.contentScore))}>
          {fb.contentScore}
          <span className="text-sm font-normal text-muted">/100</span>
        </span>
        <span className="rounded-full border border-border px-2 py-0.5 text-[11.5px] font-medium text-muted">
          {CLASS_LABEL[fb.class]}
        </span>
      </div>

      <ul className="mt-3 space-y-1 text-[13px] text-foreground">
        {fb.strengths.map((s, i) => (
          <li key={i} className="flex gap-2">
            <span className="shrink-0 text-success" aria-hidden>
              ✓
            </span>
            {s}
          </li>
        ))}
        <li className="flex gap-2">
          <span className="mt-[3px] shrink-0 text-warning-ink" aria-hidden>
            ▲
          </span>
          {fb.improvement}
        </li>
      </ul>

      {fb.rewrite && (
        <div className="mt-3 rounded-xl border border-border bg-background p-3">
          <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-muted">
            A version in your own words
          </p>
          {fb.rewriteSource && (
            <p className="mb-1.5 text-[12px] font-medium text-accent">
              Built from your story: {fb.rewriteSource}
            </p>
          )}
          <p className="text-[13px] leading-relaxed text-foreground">{fb.rewrite}</p>
        </div>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setRetryOpen((o) => !o)}
          className="rounded-lg border border-border bg-surface px-3 py-1.5 text-[12.5px] font-semibold text-foreground transition hover:bg-background focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
        >
          Practice this again
        </button>
        {fb.class === 'story' && answerText && (
          <button
            type="button"
            onClick={doSave}
            disabled={saved}
            className="rounded-lg border border-border bg-surface px-3 py-1.5 text-[12.5px] font-semibold text-foreground transition hover:bg-background disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
          >
            {saved ? 'Saved to story bank' : 'Save to story bank'}
          </button>
        )}
      </div>

      {retryOpen && (
        <div className="mt-3 border-t border-border pt-3">
          <textarea
            value={retryText}
            onChange={(e) => setRetryText(e.target.value)}
            rows={4}
            placeholder="Try the answer again, tighter and with a specific incident."
            className="w-full resize-y rounded-lg border border-border bg-background px-3 py-2 text-[13px] outline-none focus-visible:border-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          />
          <div className="mt-2 flex items-center gap-3">
            <button
              type="button"
              onClick={doRetry}
              disabled={retrying || retryText.trim() === ''}
              className="rounded-lg bg-accent-dark px-3 py-1.5 text-[12.5px] font-semibold text-accent-fg transition hover:brightness-105 disabled:opacity-60"
            >
              {retrying ? 'Checking…' : 'Check this version'}
            </button>
            {retryClass && (
              <span className="text-[12.5px] text-muted">
                Was <b className="text-foreground">{CLASS_LABEL[fb.class]}</b> → now{' '}
                <b className="text-foreground">{CLASS_LABEL[retryClass]}</b>
              </span>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export function FeedbackView({
  sessionId,
  plan,
  feedback,
  answers,
}: {
  sessionId: string;
  plan: CoachPlan;
  feedback: SessionFeedback;
  answers: Record<string, string>;
}) {
  const track = useTrack();
  const mountedAt = useRef(0);
  useEffect(() => {
    mountedAt.current = Date.now();
    return () => {
      track('coach_feedback_viewed', { session_id: sessionId, dwell_ms: Date.now() - mountedAt.current });
    };
  }, [track, sessionId]);

  const order = new Map(plan.questions.map((q, i) => [q.id, i]));
  const ordered = [...feedback.answers].sort(
    (a, b) => (order.get(a.questionId) ?? 99) - (order.get(b.questionId) ?? 99),
  );

  return (
    <div className="space-y-4">
      {feedback.scoredBy === 'none' ? (
        <div className="rounded-2xl border border-border bg-surface p-6">
          <p className="text-sm text-foreground">Scoring is unavailable right now. Your transcript is saved.</p>
          <p className="mt-3 text-[13px] text-muted">{deliveryLine(feedback.delivery)}</p>
        </div>
      ) : (
        <>
          {feedback.overall && (
            <div className="rounded-2xl border border-border bg-surface p-5">
              <p className="text-[14px] leading-relaxed text-foreground">{feedback.overall}</p>
            </div>
          )}

          {ordered.map((fb) => {
            const q = plan.questions.find((x) => x.id === fb.questionId);
            return (
              <AnswerCard
                key={fb.questionId}
                fb={fb}
                question={q ? { text: q.text, targets: q.targets, competency: q.competency } : undefined}
                answerText={answers[fb.questionId]}
                sessionId={sessionId}
              />
            );
          })}

          <p className="px-1 text-[13px] text-muted">{deliveryLine(feedback.delivery)}</p>
        </>
      )}
    </div>
  );
}
