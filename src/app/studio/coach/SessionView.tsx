'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { cx } from '@/components/ui';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { useTrack } from '@/lib/analytics/useTrack';
import type { CoachMode, CoachPlan, SessionFeedback } from '@/lib/types';
import { submitAnswer, submitAnswerAudio, pauseSession, endSession, retryAnswer } from './actions';
import { useRecorder, type RecorderError } from './useRecorder';
import { AudioPlayer } from './AudioPlayer';

type Line = { who: 'interviewer' | 'you'; text: string };
type LastAnswer = { questionId: string | null; text: string; blobUrl: string };

const countWords = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;
const mmss = (secs: number) => `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;

export function SessionView({
  sessionId,
  plan,
  firstInterviewerText,
  firstInterviewerAudioBase64,
  initialMode,
  onComplete,
}: {
  sessionId: string;
  plan: CoachPlan;
  firstInterviewerText: string;
  firstInterviewerAudioBase64: string | null;
  initialMode: CoachMode;
  onComplete: (feedback: SessionFeedback, answers: Record<string, string>) => void;
}) {
  const total = plan.questions.length;
  const track = useTrack();

  const [mode, setMode] = useState<CoachMode>(initialMode);
  const [transcript, setTranscript] = useState<Line[]>([{ who: 'interviewer', text: firstInterviewerText }]);
  const [currentLine, setCurrentLine] = useState(firstInterviewerText);
  const [currentAudio, setCurrentAudio] = useState<string | null>(firstInterviewerAudioBase64);
  const [questionsAsked, setQuestionsAsked] = useState(1);
  const [currentQuestionId, setCurrentQuestionId] = useState<string | null>(plan.questions[0]?.id ?? null);

  // Text mode
  const [answer, setAnswer] = useState('');
  const [pending, setPending] = useState(false);

  // Voice mode
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [lastAnswer, setLastAnswer] = useState<LastAnswer | null>(null);
  const [correcting, setCorrecting] = useState(false);
  const [correction, setCorrection] = useState('');
  const [correctionPending, setCorrectionPending] = useState(false);

  const [finishing, setFinishing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showTranscript, setShowTranscript] = useState(false);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [pauseLeft, setPauseLeft] = useState<number | null>(null);
  const [elapsed, setElapsed] = useState(0);

  const answers = useRef<Record<string, string>>({});
  const startedAt = useRef(0);
  const blobUrlsRef = useRef<string[]>([]);

  // Perceived wait = stop-tap to first interviewer audio. Measured here and sent
  // with the following answer so the server can store it on that turn.
  const stopTapAt = useRef<number | null>(null);
  const awaitingFirstAudio = useRef(false);
  const perceivedPending = useRef<number | null>(null);

  useEffect(() => {
    startedAt.current = Date.now();
    const t = setInterval(() => setElapsed(Math.floor((Date.now() - startedAt.current) / 1000)), 1000);
    return () => clearInterval(t);
  }, []);

  // Replay URLs for the user's own answers live only for the session.
  useEffect(() => {
    const urls = blobUrlsRef.current;
    return () => urls.forEach((u) => URL.revokeObjectURL(u));
  }, []);

  // Pause countdown. The final tick clears to null inside the updater, so the
  // effect body itself never calls setState synchronously.
  useEffect(() => {
    if (pauseLeft === null || pauseLeft <= 0) return;
    const t = setTimeout(() => setPauseLeft((p) => (p !== null && p > 1 ? p - 1 : null)), 1000);
    return () => clearTimeout(t);
  }, [pauseLeft]);

  const finish = useCallback(async () => {
    setFinishing(true);
    const res = await endSession(sessionId);
    setFinishing(false);
    if ('error' in res) {
      setError(res.error);
      return;
    }
    onComplete(res.feedback, answers.current);
  }, [sessionId, onComplete]);

  const fallbackToText = useCallback(
    (reason: 'mic_denied' | 'stt_failed' | 'tts_failed' | 'voice_unavailable' | 'voice_limit' | 'user_choice') => {
      track('coach_voice_fallback_to_text', { session_id: sessionId, reason });
      submittingRef.current = false;
      setSubmitting(false);
      setMode('text');
    },
    [sessionId, track],
  );

  const handleRecorderError = useCallback(
    (e: RecorderError) => {
      // A recorder failure is terminal for voice: land in text mode with the
      // session intact rather than showing an error screen.
      if (e === 'mic_denied') {
        track('coach_mic_denied', { session_id: sessionId });
        fallbackToText('mic_denied');
      } else {
        fallbackToText('voice_unavailable');
      }
    },
    [sessionId, track, fallbackToText],
  );

  const applyInterviewer = useCallback(
    (it: { text: string; kind: string; question_id: string | null }, audio: string | null) => {
      setTranscript((prev) => [...prev, { who: 'interviewer', text: it.text }]);
      setCurrentLine(it.text);
      setCurrentAudio(audio);
      if (it.kind === 'question') {
        setQuestionsAsked((q) => q + 1);
        setCurrentQuestionId(it.question_id);
      }
    },
    [],
  );

  // Called by the recorder once a clip is ready (an event, not an effect).
  const submitVoice = useCallback(
    async (clip: Blob, clipMime: string) => {
      if (submittingRef.current) return;
      const answeredQuestionId = currentQuestionId;
      submittingRef.current = true;
      setSubmitting(true);
      setError(null);
      setCorrecting(false);

      const baseMime = (clipMime.split(';')[0] || 'audio/webm').trim();
      const ext = baseMime.includes('mp4') ? 'mp4' : baseMime.includes('ogg') ? 'ogg' : 'webm';
      const fd = new FormData();
      fd.append('audio', new File([clip], `answer.${ext}`, { type: baseMime }));
      if (perceivedPending.current !== null) {
        fd.append('perceived_ms', String(perceivedPending.current));
        perceivedPending.current = null;
      }
      const blobUrl = URL.createObjectURL(clip);

      const res = await submitAnswerAudio(sessionId, fd);

      if ('error' in res) {
        URL.revokeObjectURL(blobUrl);
        if (res.error === 'voice_unavailable') return fallbackToText('voice_unavailable');
        if (res.error === 'stt_failed') return fallbackToText('stt_failed');
        if (res.error === 'voice_limit') {
          fallbackToText('voice_limit');
          setError("You've used today's spoken answers. Keep going by typing; speaking comes back tomorrow.");
          return;
        }
        // A validation error (empty, too long, bad format): stay in voice and
        // let them record again. recState stays 'stopped', which shows the
        // "Tap to answer" button.
        setError(res.error);
        submittingRef.current = false;
        setSubmitting(false);
        return;
      }

      setLatencyMs(res.latencyMs);
      if (answeredQuestionId && !answers.current[answeredQuestionId]) {
        answers.current[answeredQuestionId] = res.transcript;
      }
      blobUrlsRef.current.push(blobUrl);
      setTranscript((prev) => [...prev, { who: 'you', text: res.transcript }]);
      setLastAnswer({ questionId: answeredQuestionId, text: res.transcript, blobUrl });

      if (res.done) {
        submittingRef.current = false;
        setSubmitting(false);
        await finish();
        return;
      }
      if (res.interviewerTurn) applyInterviewer(res.interviewerTurn, res.interviewerAudioBase64);
      submittingRef.current = false;
      setSubmitting(false);
    },
    [currentQuestionId, sessionId, fallbackToText, applyInterviewer, finish],
  );

  const {
    state: recState,
    level,
    secondsLeft,
    start: startRecording,
    stop: stopRecording,
  } = useRecorder({
    onClip: (clip, clipMime) => void submitVoice(clip, clipMime),
    onError: handleRecorderError,
  });

  // ---- text send ----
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
    if (res.interviewerTurn) applyInterviewer(res.interviewerTurn, null);
    setPending(false);
  }

  async function saveCorrection() {
    const corrected = correction.trim();
    if (!corrected || !lastAnswer) return;
    if (!lastAnswer.questionId) {
      setCorrecting(false);
      return;
    }
    setCorrectionPending(true);
    const res = await retryAnswer(sessionId, lastAnswer.questionId, corrected, false);
    setCorrectionPending(false);
    if ('error' in res) {
      setError(res.error);
      return;
    }
    setTranscript((prev) => {
      const idx = prev.map((l) => l.who).lastIndexOf('you');
      return idx === -1 ? prev : prev.map((l, i) => (i === idx ? { ...l, text: corrected } : l));
    });
    answers.current[lastAnswer.questionId] = corrected;
    setLastAnswer((la) => (la ? { ...la, text: corrected } : la));
    setCorrecting(false);
  }

  function takeAMoment() {
    if (pauseLeft === null) {
      setPauseLeft(30);
      void pauseSession(sessionId);
    }
  }

  const words = countWords(answer);
  const prior = transcript.slice(0, -1);
  const busy = pending || submitting;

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
        <div className="flex items-start justify-between gap-3">
          <p className="text-[17px] font-semibold leading-snug text-foreground">{currentLine}</p>
          {mode === 'voice' && currentAudio && (
            <span className="shrink-0">
              <AudioPlayer
                base64={currentAudio}
                autoPlay
                label="Replay question"
                onStarted={() => {
                  if (awaitingFirstAudio.current && stopTapAt.current !== null) {
                    perceivedPending.current = Math.round(performance.now() - stopTapAt.current);
                    awaitingFirstAudio.current = false;
                  }
                }}
              />
            </span>
          )}
        </div>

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

      {mode === 'voice' ? (
        <div className="rounded-2xl border border-border bg-surface p-5">
          {lastAnswer && (
            <div className="mb-4 rounded-xl border border-border bg-background p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12px] font-semibold text-muted">You said</span>
                <AudioPlayer src={lastAnswer.blobUrl} label="Replay your answer" />
              </div>
              {correcting ? (
                <div className="mt-2">
                  <textarea
                    value={correction}
                    onChange={(e) => setCorrection(e.target.value)}
                    rows={3}
                    className="w-full resize-y rounded-lg border border-border bg-surface px-3 py-2 text-sm outline-none focus-visible:border-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                  />
                  <div className="mt-2 flex gap-2">
                    <button
                      type="button"
                      onClick={saveCorrection}
                      disabled={correctionPending || correction.trim() === ''}
                      className="rounded-lg bg-accent px-3 py-1.5 text-[13px] font-semibold text-accent-fg transition hover:opacity-90 disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
                    >
                      {correctionPending ? 'Saving…' : 'Save correction'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setCorrecting(false)}
                      className="rounded-lg border border-border bg-surface px-3 py-1.5 text-[13px] font-semibold text-foreground transition hover:bg-background"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <p className="mt-1 text-[13.5px] leading-relaxed text-ink-2">{lastAnswer.text}</p>
                  <div className="mt-1 flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        setCorrection(lastAnswer.text);
                        setCorrecting(true);
                      }}
                      className="text-[12px] font-medium text-accent hover:underline"
                    >
                      That is not what I said
                    </button>
                    {latencyMs != null && (
                      <span className="text-[11.5px] text-muted">that took {(latencyMs / 1000).toFixed(1)}s</span>
                    )}
                  </div>
                </>
              )}
            </div>
          )}

          {submitting ? (
            <div className="flex items-center gap-2 py-4 text-sm text-muted">
              <span className="h-4 w-4 animate-[wspin_.8s_linear_infinite] rounded-full border-2 border-border border-t-accent" />
              Interviewer is thinking…
            </div>
          ) : recState === 'recording' ? (
            <div className="flex flex-col items-center gap-3 py-2">
              <button
                type="button"
                onClick={() => {
                  stopTapAt.current = performance.now();
                  awaitingFirstAudio.current = true;
                  stopRecording();
                }}
                className="flex h-16 w-full max-w-xs items-center justify-center gap-2 rounded-2xl bg-danger px-6 text-base font-bold text-white shadow-sm transition active:translate-y-px focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
              >
                <span aria-hidden="true">■</span> Tap when done
              </button>
              <div className="h-2 w-full max-w-xs overflow-hidden rounded-full bg-border" aria-hidden="true">
                <div
                  className="h-full rounded-full bg-accent"
                  style={{ width: `${Math.min(100, Math.round(level * 140))}%` }}
                />
              </div>
              <p className="text-[12px] text-muted" aria-live="polite">
                {secondsLeft !== null ? (
                  <span className="font-semibold text-warning-ink tabular-nums">
                    0:{String(secondsLeft).padStart(2, '0')} left
                  </span>
                ) : (
                  'Listening… tap when you have finished your answer.'
                )}
              </p>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-2 py-2">
              <button
                type="button"
                onClick={startRecording}
                className="flex h-16 w-full max-w-xs items-center justify-center gap-2 rounded-2xl bg-[linear-gradient(180deg,var(--accent-strong),var(--accent-dark))] px-6 text-base font-bold text-accent-fg shadow-sm transition hover:brightness-105 active:translate-y-px focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
              >
                <span aria-hidden="true">🎙</span> Tap to answer
              </button>
              <p className="text-[12px] text-muted">Answer out loud, then tap again to send.</p>
            </div>
          )}

          <div className="mt-4 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={takeAMoment}
              disabled={busy || recState === 'recording' || pauseLeft !== null}
              className="rounded-xl border border-border bg-surface px-4 py-2 text-[13px] font-semibold text-foreground transition hover:bg-background disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
            >
              {pauseLeft !== null ? `Take your time… ${pauseLeft}s` : 'Give me a moment'}
            </button>
            <button
              type="button"
              onClick={() => setConfirmEnd(true)}
              disabled={busy || recState === 'recording'}
              className="ml-auto rounded-xl border border-danger/35 bg-transparent px-4 py-2 text-[13px] font-semibold text-danger transition hover:bg-bad-bg disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
            >
              End practice
            </button>
          </div>
        </div>
      ) : (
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
              onClick={takeAMoment}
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
      )}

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
