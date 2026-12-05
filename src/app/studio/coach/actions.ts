'use server';

/**
 * Server Actions for the interview coach: the only write path. Every action
 * authenticates, scopes every read and write by user_id (RLS enforces it too),
 * guards LLM work, and never throws — it returns { ...data } | { error } like
 * the resume studio. coach_turns is append-only, so an answer is classified
 * before it is inserted, never patched afterward.
 */

import { revalidatePath } from 'next/cache';
import { after } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import type { Database, Json } from '@/lib/db';
import type {
  AnswerClassification,
  CoachMode,
  CoachPlan,
  CoachSessionKind,
  CoachTurn,
  ResumeSignal,
  SessionFeedback,
} from '@/lib/types';
import { loadCandidate, loadCoachBrief } from '@/lib/coach/load-brief';
import { buildPlan } from '@/lib/coach/plan';
import { generalDrillQuestion, generalPlan } from '@/lib/coach/general-plan';
import { nextTurn } from '@/lib/coach/turn';
import { interviewerLine, DETERMINISTIC_FOLLOWUP_LINES } from '@/lib/coach/prompts/interviewer';
import { classifyAnswer } from '@/lib/coach/classify';
import { scoreSession } from '@/lib/coach/score';
import { deliveryStats } from '@/lib/coach/delivery';
import { isVoiceEnabled } from '@/lib/voice';
import { transcribe } from '@/lib/voice/stt';
import { synthesize } from '@/lib/voice/tts';
import { claimEntitlement } from '@/lib/entitlements/claim';
import { entitlementStatus, type EntitlementStatus } from '@/lib/entitlements/status';
import { claimLlmCalls, COACH_DAILY_CALL_CAP } from '@/lib/matching/llmBudget';
import { track } from '@/lib/analytics/track';

type TurnInsert = Database['public']['Tables']['coach_turns']['Insert'];
type SessionRow = Database['public']['Tables']['coach_sessions']['Row'];
type SupabaseServer = Awaited<ReturnType<typeof createClient>>;

const rowToTurn = (row: unknown): CoachTurn => row as CoachTurn;

async function loadSession(supabase: SupabaseServer, userId: string, sessionId: string) {
  const { data: session } = await supabase
    .from('coach_sessions')
    .select('*')
    .eq('id', sessionId)
    .eq('user_id', userId)
    .maybeSingle();
  if (!session) return null;

  const { data: turns } = await supabase
    .from('coach_turns')
    .select('*')
    .eq('session_id', sessionId)
    .eq('user_id', userId)
    .order('idx', { ascending: true });

  return { session, turns: (turns ?? []).map(rowToTurn) };
}

const nextIdxOf = (turns: CoachTurn[]): number => turns.reduce((m, t) => Math.max(m, t.idx), -1) + 1;

// ─────────────────────────────────────────────────────────── voice audio cache

/**
 * Per-instance memo of synthesized interviewer lines, keyed by the exact text.
 * The interviewer's lines are deterministic — classic questions, gap questions,
 * and the three follow-up lines are identical across users and turns — so once
 * one is synthesized this instance never pays for it again. Bounded so a
 * long-lived instance cannot grow without limit.
 */
const audioMemo = new Map<string, string>();

async function synthCached(text: string): Promise<string | null> {
  const hit = audioMemo.get(text);
  if (hit !== undefined) return hit;
  const tts = await synthesize(text);
  if (!tts) return null;
  const b64 = tts.audio.toString('base64');
  if (audioMemo.size >= 200) audioMemo.clear();
  audioMemo.set(text, b64);
  return b64;
}

/** The base64 MP3 stashed on the session for this exact line, or null on a miss. */
function readNextAudioCache(session: SessionRow, text: string): string | null {
  const cache = session.next_audio_cache as { text?: string; audio?: string } | null;
  return cache && cache.text === text && typeof cache.audio === 'string' ? cache.audio : null;
}

/**
 * The advance line the engine will speak the next time it moves off the question
 * now being asked, so it can be synthesized ahead of the candidate's answer.
 * Null at the end of the plan. `askedQuestionId` is the question the next answer
 * belongs to (the one just asked); its ack seed is that question's index.
 */
function nextAdvanceLine(plan: CoachPlan, askedQuestionId: string | null): { text: string } | null {
  if (!askedQuestionId) return null;
  const askedIndex = plan.questions.findIndex((q) => q.id === askedQuestionId);
  const nextQ = askedIndex >= 0 ? plan.questions[askedIndex + 1] : undefined;
  if (!nextQ) return null;
  return { text: interviewerLine({ kind: 'advance' }, nextQ, askedIndex) };
}

// ─────────────────────────────────────────────────────────────── start

/**
 * Start a session. `jobId` null is general practice: questions from the résumé
 * and the ones most interviews ask, with no job or application behind them.
 */
export async function startSession(
  jobId: string | null,
  applicationId: string | null,
  mode: CoachMode,
  kind: CoachSessionKind,
): Promise<
  | { sessionId: string; plan: CoachPlan; firstTurn: CoachTurn; firstTurnAudioBase64: string | null }
  | { error: string; status?: EntitlementStatus }
> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: 'You must be signed in to practice.' };

  // A job session plans from the job's brief; general practice from the
  // résumé alone, rotated by how many general sessions came before.
  let plan: CoachPlan;
  if (jobId) {
    const loaded = await loadCoachBrief(supabase, user.id, jobId);
    if ('error' in loaded) return { error: loaded.error };
    plan = await buildPlan(loaded.brief, loaded.focus);
  } else {
    const loaded = await loadCandidate(supabase, user.id);
    if ('error' in loaded) return { error: loaded.error };
    const { count, error: countError } = await supabase
      .from('coach_sessions')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', user.id)
      .is('job_id', null);
    if (countError) return { error: 'Could not start the session. Please try again.' };
    plan = generalPlan(loaded.signal, count ?? 0);
  }

  const entitlementKey = kind === 'drill' ? 'coach_drill' : 'coach_sessions';
  const claim = await claimEntitlement(supabase, user.id, entitlementKey, 1);
  if (claim.error) return { error: claim.error };
  if (claim.granted === 0) {
    return { error: 'limit', status: await entitlementStatus(supabase, user.id, entitlementKey) };
  }

  if (kind === 'drill') {
    const drillQ = jobId
      ? (plan.questions.find((q) => q.source === 'gap') ?? plan.questions[0])
      : generalDrillQuestion(plan);
    if (drillQ) plan = { ...plan, questions: [drillQ] };
  }

  const firstQuestion = plan.questions[0];
  if (!firstQuestion) return { error: 'Could not build a practice session. Please try again.' };

  const { data: session } = await supabase
    .from('coach_sessions')
    .insert({
      user_id: user.id,
      job_id: jobId,
      application_id: applicationId,
      mode,
      kind,
      status: 'active',
      plan: plan as unknown as Json,
      turn_count: 1,
    })
    .select('id')
    .single();
  if (!session) return { error: 'Could not start the session. Please try again.' };

  const { data: firstTurn } = await supabase
    .from('coach_turns')
    .insert({
      session_id: session.id,
      user_id: user.id,
      idx: 0,
      role: 'interviewer',
      kind: 'question',
      question_id: firstQuestion.id,
      text: firstQuestion.text,
    })
    .select('*')
    .single();
  if (!firstTurn) return { error: 'Could not start the session. Please try again.' };

  // Pre-synthesize the opening question for a voice session so it opens with
  // audio ready rather than waiting on a first round-trip. A synthesis failure
  // just leaves the audio null and the client shows the text.
  let firstTurnAudioBase64: string | null = null;
  if (mode === 'voice' && isVoiceEnabled()) {
    firstTurnAudioBase64 = await synthCached(firstQuestion.text);

    // After the response is sent — while they read and answer the first
    // question — cache the second question's audio so the first advance is fast
    // too, and warm the follow-up lines.
    const secondLine = nextAdvanceLine(plan, firstQuestion.id);
    const sessionId = session.id;
    after(async () => {
      try {
        let cacheValue: { text: string; audio: string } | null = null;
        if (secondLine) {
          const cachedAudio = await synthCached(secondLine.text);
          if (cachedAudio) cacheValue = { text: secondLine.text, audio: cachedAudio };
        }
        await supabase
          .from('coach_sessions')
          .update({ next_audio_cache: cacheValue as unknown as Json })
          .eq('id', sessionId)
          .eq('user_id', user.id);
        await Promise.all(DETERMINISTIC_FOLLOWUP_LINES.map((l) => synthCached(l)));
      } catch (err) {
        console.error('[coach] first-question pre-synthesis failed', err);
      }
    });
  }

  revalidatePath('/studio/coach');
  if (applicationId) revalidatePath('/tracker');
  return { sessionId: session.id, plan, firstTurn: rowToTurn(firstTurn), firstTurnAudioBase64 };
}

// ─────────────────────────────────────────────────────────────── answer

interface AdvanceResult {
  interviewerTurn: CoachTurn | null;
  classification: AnswerClassification;
  done: boolean;
  /** The interviewer's next line as a base64 MP3, or null (text-only or failed). */
  audioBase64: string | null;
  /** The question the next answer belongs to; drives the pre-synthesis cache. */
  nextQuestionId: string | null;
}

/**
 * Advance the session by one candidate answer: run the turn engine, then write
 * the candidate turn (and the interviewer's reply, unless the plan is done) as
 * one append. Shared by the text and voice actions so both take exactly the same
 * turn-engine path and row shapes.
 *
 * For voice (`wantAudio`), the interviewer audio and the database writes run
 * concurrently, and the audio is served from the session's pre-synthesis cache
 * when the engine advances to the question that was synthesized ahead of time —
 * otherwise it is synthesized now (memoized). coach_turns is append-only, so the
 * metrics stamped on the rows must be known before the insert: `latencyMs` is
 * the server's decision time (STT plus the turn engine), measured by the caller;
 * the user-felt wait is captured client-side as `perceivedMs` on the candidate
 * turn instead.
 */
async function advanceAndPersist(
  supabase: SupabaseServer,
  userId: string,
  session: SessionRow,
  turns: CoachTurn[],
  text: string,
  opts: {
    candidateDurationMs?: number | null;
    candidatePerceivedMs?: number | null;
    latencyMs?: number | null;
    wantAudio?: boolean;
  } = {},
): Promise<AdvanceResult | { error: string }> {
  const plan = session.plan as unknown as CoachPlan;
  const questionTurns = turns.filter((t) => t.role === 'interviewer' && t.kind === 'question');
  const currentIndex = Math.max(0, questionTurns.length - 1);
  const lastQuestion = questionTurns[questionTurns.length - 1];
  const priorFollowups = lastQuestion
    ? turns.filter((t) => t.role === 'interviewer' && t.kind === 'followup' && t.idx > lastQuestion.idx).length
    : 0;

  // Spend backstop: reserve one coach LLM call against the per-user daily cap.
  // When it is spent the turn still advances, on the deterministic path.
  const llmClaim = await claimLlmCalls(supabase, userId, 1, COACH_DAILY_CALL_CAP);
  const result = await nextTurn({
    plan,
    currentIndex,
    priorFollowups,
    answerText: text,
    allowLlm: llmClaim.granted > 0,
  });
  const currentQuestion = plan.questions[currentIndex];
  const baseIdx = nextIdxOf(turns);
  const done = result.decision.kind === 'end';
  const isFollowup =
    result.decision.kind === 'followup_incident' ||
    result.decision.kind === 'followup_result' ||
    result.decision.kind === 'followup_concise';
  const interviewerText = done ? null : result.interviewerText;

  const rows: TurnInsert[] = [
    {
      session_id: session.id,
      user_id: userId,
      idx: baseIdx,
      role: 'candidate',
      kind: 'answer',
      question_id: currentQuestion?.id ?? null,
      text,
      duration_ms: opts.candidateDurationMs ?? null,
      perceived_ms: opts.candidatePerceivedMs ?? null,
      classification: result.classification as unknown as Json,
    },
  ];
  if (!done) {
    rows.push({
      session_id: session.id,
      user_id: userId,
      idx: baseIdx + 1,
      role: 'interviewer',
      kind: isFollowup ? 'followup' : 'question',
      question_id: result.nextQuestionId,
      text: result.interviewerText,
      latency_ms: opts.latencyMs ?? null,
    });
  }

  // Serve the interviewer audio from the pre-synthesis cache on an advance, and
  // otherwise synthesize it now — but concurrently with the writes, never in
  // series, so the audio and the persistence share one wait.
  let cachedAudio: string | null = null;
  let synthText: string | null = null;
  if (opts.wantAudio && interviewerText) {
    cachedAudio = readNextAudioCache(session, interviewerText);
    if (!cachedAudio) synthText = interviewerText;
  }

  const writeWork = (async (): Promise<{ inserted: CoachTurn[] } | { error: string }> => {
    const { data, error } = await supabase.from('coach_turns').insert(rows).select('*');
    if (error) return { error: 'Could not record the answer. Please try again.' };
    await supabase
      .from('coach_sessions')
      .update({ turn_count: session.turn_count + rows.length })
      .eq('id', session.id)
      .eq('user_id', userId);
    return { inserted: (data ?? []).map(rowToTurn) };
  })();

  const [writeResult, synthResult] = await Promise.all([
    writeWork,
    synthText ? synthCached(synthText) : Promise.resolve<string | null>(cachedAudio),
  ]);
  if ('error' in writeResult) return { error: writeResult.error };

  revalidatePath('/studio/coach');
  if (session.application_id) revalidatePath('/tracker');

  const interviewerRow = writeResult.inserted.find((t) => t.role === 'interviewer');
  return {
    interviewerTurn: done || !interviewerRow ? null : interviewerRow,
    classification: result.classification,
    done,
    audioBase64: opts.wantAudio ? synthResult : null,
    nextQuestionId: result.nextQuestionId,
  };
}

export async function submitAnswer(
  sessionId: string,
  text: string,
): Promise<{ interviewerTurn: CoachTurn | null; classification: AnswerClassification; done: boolean } | { error: string }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: 'You must be signed in.' };

  const loaded = await loadSession(supabase, user.id, sessionId);
  if (!loaded) return { error: 'Session not found.' };
  const { session, turns } = loaded;
  if (session.status !== 'active') return { error: 'This session has ended.' };

  const res = await advanceAndPersist(supabase, user.id, session, turns, text);
  if ('error' in res) return res;
  return { interviewerTurn: res.interviewerTurn, classification: res.classification, done: res.done };
}

// ─────────────────────────────────────────────────────────── answer (voice)

const VOICE_MIME_ALLOW = new Set(['audio/webm', 'audio/mp4', 'audio/ogg']);
const VOICE_MAX_BYTES = 3 * 1024 * 1024;

/**
 * The voice twin of submitAnswer: accept a recorded answer as audio and return
 * the interviewer's next line as audio, on the same turn engine.
 *
 * We never persist the audio. Transcripts and durations are the record: privacy
 * is simpler, storage is cheaper, and the user can replay their own answer from
 * the in-browser blob during the session. Every failure degrades rather than
 * blocking — no voice keys returns 'voice_unavailable' so the client falls back
 * to text, a transcription failure returns 'stt_failed', and a synthesis failure
 * returns the interviewer line as text with null audio.
 */
export async function submitAnswerAudio(
  sessionId: string,
  form: FormData,
): Promise<
  | {
      transcript: string;
      interviewerTurn: CoachTurn | null;
      interviewerAudioBase64: string | null;
      classification: AnswerClassification;
      done: boolean;
      latencyMs: number;
    }
  | { error: string }
> {
  const t0 = performance.now();
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: 'You must be signed in.' };

  const loaded = await loadSession(supabase, user.id, sessionId);
  if (!loaded) return { error: 'Session not found.' };
  const { session, turns } = loaded;
  if (session.status !== 'active') return { error: 'This session has ended.' };

  const file = form.get('audio');
  if (!(file instanceof File)) return { error: 'No audio was received.' };
  const mime = (file.type || '').split(';')[0].trim();
  if (!VOICE_MIME_ALLOW.has(mime)) return { error: 'That audio format is not supported.' };
  if (file.size === 0) return { error: 'The recording was empty.' };
  if (file.size > VOICE_MAX_BYTES) return { error: 'That recording is too long. Keep answers under a couple of minutes.' };

  // Checked after the cheap validations so an oversized or malformed upload is
  // rejected before we spend a transcription call on it.
  if (!isVoiceEnabled()) return { error: 'voice_unavailable' };

  // The wait the user felt on the previous turn (stop-tap to first audio),
  // measured client-side and stored on this answer's candidate turn.
  const perceivedRaw = form.get('perceived_ms');
  const perceivedMs =
    typeof perceivedRaw === 'string' && /^\d+$/.test(perceivedRaw)
      ? Math.min(600_000, Number.parseInt(perceivedRaw, 10))
      : null;

  // Every transcription is a paid call, so it claims against the coach's daily
  // cap before Groq hears anything. When the cap is spent the session carries
  // on in text (the client says why) rather than transcribing for free.
  const sttClaim = await claimLlmCalls(supabase, user.id, 1, COACH_DAILY_CALL_CAP);
  if (sttClaim.error) {
    console.error(`[coach] transcription claim failed for ${user.id}: ${sttClaim.error}`);
    return { error: 'voice_limit' };
  }
  if (sttClaim.granted === 0) return { error: 'voice_limit' };

  const audio = Buffer.from(await file.arrayBuffer());
  const stt = await transcribe(audio, mime);
  if (!stt) return { error: 'stt_failed' };

  // The server's decision latency: entry through transcription and the turn
  // engine, which is what precedes any audio. Synthesis runs concurrently with
  // the writes below, so it is not on this figure.
  const decisionLatencyMs = Math.round(performance.now() - t0);

  const res = await advanceAndPersist(supabase, user.id, session, turns, stt.text, {
    candidateDurationMs: stt.durationMs,
    candidatePerceivedMs: perceivedMs,
    latencyMs: decisionLatencyMs,
    wantAudio: true,
  });
  if ('error' in res) return res;

  // After the response is sent — while the candidate is answering — synthesize
  // the next planned question and stash it on the session, so the next advance
  // serves audio from cache instead of waiting on TTS. Warm the follow-up lines
  // too; they are identical for everyone.
  const plan = session.plan as unknown as CoachPlan;
  const nextLine = res.done ? null : nextAdvanceLine(plan, res.nextQuestionId);
  after(async () => {
    try {
      let cacheValue: { text: string; audio: string } | null = null;
      if (nextLine) {
        const cachedAudio = await synthCached(nextLine.text);
        if (cachedAudio) cacheValue = { text: nextLine.text, audio: cachedAudio };
      }
      await supabase
        .from('coach_sessions')
        .update({ next_audio_cache: cacheValue as unknown as Json })
        .eq('id', session.id)
        .eq('user_id', user.id);
      await Promise.all(DETERMINISTIC_FOLLOWUP_LINES.map((l) => synthCached(l)));
    } catch (err) {
      console.error('[coach] pre-synthesis failed', err);
    }
  });

  return {
    transcript: stt.text,
    interviewerTurn: res.interviewerTurn,
    interviewerAudioBase64: res.audioBase64,
    classification: res.classification,
    done: res.done,
    latencyMs: Math.round(performance.now() - t0),
  };
}

// ─────────────────────────────────────────────────────────────── pause / retry

export async function pauseSession(sessionId: string): Promise<{ ok: true } | { error: string }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: 'You must be signed in.' };

  const loaded = await loadSession(supabase, user.id, sessionId);
  if (!loaded) return { error: 'Session not found.' };

  const { error } = await supabase.from('coach_turns').insert({
    session_id: sessionId,
    user_id: user.id,
    idx: nextIdxOf(loaded.turns),
    role: 'candidate',
    kind: 'pause',
    text: 'moment',
  });
  if (error) return { error: 'Could not pause.' };
  revalidatePath('/studio/coach');
  return { ok: true };
}

export async function retryAnswer(
  sessionId: string,
  questionId: string,
  text: string,
  fromFeedback = false,
): Promise<{ classification: AnswerClassification } | { error: string }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: 'You must be signed in.' };

  const loaded = await loadSession(supabase, user.id, sessionId);
  if (!loaded) return { error: 'Session not found.' };
  const plan = loaded.session.plan as unknown as CoachPlan;
  const question = plan.questions.find((q) => q.id === questionId);
  if (!question) return { error: 'Question not found.' };

  const classification = await classifyAnswer(question, text);

  const { error } = await supabase.from('coach_turns').insert({
    session_id: sessionId,
    user_id: user.id,
    idx: nextIdxOf(loaded.turns),
    role: 'candidate',
    kind: 'retry',
    question_id: questionId,
    text,
    classification: classification as unknown as Json,
  });
  if (error) return { error: 'Could not record the retry.' };

  if (fromFeedback) await track('coach_retry_prompted', { session_id: sessionId, question_id: questionId });
  revalidatePath('/studio/coach');
  return { classification };
}

// ─────────────────────────────────────────────────────────────── end / abandon

export async function endSession(sessionId: string): Promise<{ feedback: SessionFeedback } | { error: string }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: 'You must be signed in.' };

  const loaded = await loadSession(supabase, user.id, sessionId);
  if (!loaded) return { error: 'Session not found.' };
  const { session, turns } = loaded;
  const plan = session.plan as unknown as CoachPlan;

  // The user's saved stories, so scoring can offer to reuse one as a rewrite
  // when it fits a question's target — the story bank feeding the next session.
  const { data: storyRows } = await supabase
    .from('coach_stories')
    .select('title, competency, body')
    .eq('user_id', user.id)
    .order('updated_at', { ascending: false })
    .limit(50);
  const stories = (storyRows ?? []).map((s) => ({ title: s.title, competency: s.competency, body: s.body }));

  // The scoring pass is one Sonnet call; reserve it against the daily coach
  // cap. When the budget is spent, end the session unscored rather than skip
  // the cap.
  // A job session is scored against that job's brief; general practice (no
  // job) against the résumé alone. Scoring only needs the candidate side, and
  // the plan carries the role it was built for.
  const scoreClaim = await claimLlmCalls(supabase, user.id, 1, COACH_DAILY_CALL_CAP);
  let scoringInput: { candidate: ResumeSignal; resumeText: string } | null = null;
  if (scoreClaim.granted > 0) {
    if (session.job_id) {
      const briefLoaded = await loadCoachBrief(supabase, user.id, session.job_id);
      if (!('error' in briefLoaded)) {
        scoringInput = { candidate: briefLoaded.brief.candidate, resumeText: briefLoaded.resumeText };
      }
    } else {
      const loaded = await loadCandidate(supabase, user.id);
      if (!('error' in loaded)) scoringInput = { candidate: loaded.signal, resumeText: loaded.resumeText ?? '' };
    }
  }
  const feedback: SessionFeedback =
    scoringInput
      ? await scoreSession(scoringInput.candidate, plan, turns, scoringInput.resumeText, stories)
      : {
          answers: [],
          overall: '',
          retryFirst: [],
          delivery: deliveryStats(turns),
          scoredBy: 'none',
          scoredAt: new Date().toISOString(),
        };

  await supabase
    .from('coach_sessions')
    .update({ status: 'completed', completed_at: new Date().toISOString(), feedback: feedback as unknown as Json })
    .eq('id', sessionId)
    .eq('user_id', user.id);

  revalidatePath('/studio/coach');
  if (session.application_id) revalidatePath('/tracker');
  return { feedback };
}

export async function abandonSession(sessionId: string): Promise<{ ok: true } | { error: string }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: 'You must be signed in.' };

  await supabase
    .from('coach_sessions')
    .update({ status: 'abandoned' })
    .eq('id', sessionId)
    .eq('user_id', user.id)
    .eq('status', 'active');
  revalidatePath('/studio/coach');
  return { ok: true };
}

// ─────────────────────────────────────────────────────────────── story bank

export async function saveStory(
  title: string,
  body: string,
  competency: string | null,
  sourceTurnId: string | null = null,
): Promise<{ id: string } | { error: string }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: 'You must be signed in.' };

  const { data, error } = await supabase
    .from('coach_stories')
    .insert({
      user_id: user.id,
      title: title.slice(0, 120),
      body: body.slice(0, 4000),
      competency: competency,
      source_turn_id: sourceTurnId,
    })
    .select('id')
    .single();
  if (error || !data) return { error: 'Could not save the story.' };

  revalidatePath('/studio/coach');
  revalidatePath('/studio/coach/stories');
  return { id: data.id };
}

export async function updateStory(
  id: string,
  fields: { title?: string; body?: string; competency?: string | null },
): Promise<{ ok: true } | { error: string }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: 'You must be signed in.' };

  const patch: { title?: string; body?: string; competency?: string | null } = {};
  if (fields.title !== undefined) {
    const title = fields.title.trim().slice(0, 120);
    if (!title) return { error: 'A story needs a title.' };
    patch.title = title;
  }
  if (fields.body !== undefined) patch.body = fields.body.slice(0, 4000);
  if (fields.competency !== undefined) patch.competency = fields.competency?.trim() ? fields.competency.trim().slice(0, 60) : null;

  const { error } = await supabase.from('coach_stories').update(patch).eq('id', id).eq('user_id', user.id);
  if (error) return { error: 'Could not update the story.' };

  revalidatePath('/studio/coach/stories');
  return { ok: true };
}

export async function deleteStory(id: string): Promise<{ ok: true } | { error: string }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: 'You must be signed in.' };

  const { error } = await supabase.from('coach_stories').delete().eq('id', id).eq('user_id', user.id);
  if (error) return { error: 'Could not delete the story.' };

  revalidatePath('/studio/coach/stories');
  return { ok: true };
}
