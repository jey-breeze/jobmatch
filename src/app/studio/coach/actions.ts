'use server';

/**
 * Server Actions for the interview coach: the only write path. Every action
 * authenticates, scopes every read and write by user_id (RLS enforces it too),
 * guards LLM work, and never throws — it returns { ...data } | { error } like
 * the resume studio. coach_turns is append-only, so an answer is classified
 * before it is inserted, never patched afterward.
 */

import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import type { Database, Json } from '@/lib/db';
import type {
  AnswerClassification,
  CoachMode,
  CoachPlan,
  CoachSessionKind,
  CoachTurn,
  SessionFeedback,
} from '@/lib/types';
import { loadCoachBrief } from '@/lib/coach/load-brief';
import { buildPlan } from '@/lib/coach/plan';
import { nextTurn } from '@/lib/coach/turn';
import { classifyAnswer } from '@/lib/coach/classify';
import { scoreSession } from '@/lib/coach/score';
import { deliveryStats } from '@/lib/coach/delivery';
import { claimEntitlement } from '@/lib/entitlements/claim';
import { entitlementStatus, type EntitlementStatus } from '@/lib/entitlements/status';
import { track } from '@/lib/analytics/track';

type TurnInsert = Database['public']['Tables']['coach_turns']['Insert'];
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

// ─────────────────────────────────────────────────────────────── start

export async function startSession(
  jobId: string,
  applicationId: string | null,
  mode: CoachMode,
  kind: CoachSessionKind,
): Promise<{ sessionId: string; plan: CoachPlan; firstTurn: CoachTurn } | { error: string; status?: EntitlementStatus }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: 'You must be signed in to practice.' };

  const loaded = await loadCoachBrief(supabase, user.id, jobId);
  if ('error' in loaded) return { error: loaded.error };

  const entitlementKey = kind === 'drill' ? 'coach_drill' : 'coach_sessions';
  const claim = await claimEntitlement(supabase, user.id, entitlementKey, 1);
  if (claim.error) return { error: claim.error };
  if (claim.granted === 0) {
    return { error: 'limit', status: await entitlementStatus(supabase, user.id, entitlementKey) };
  }

  let plan = await buildPlan(loaded.brief, loaded.focus);
  if (kind === 'drill') {
    const drillQ = plan.questions.find((q) => q.source === 'gap') ?? plan.questions[0];
    if (drillQ) plan = { ...plan, questions: [drillQ] };
  }

  const firstQuestion = plan.questions[0];
  if (!firstQuestion) return { error: 'Could not build a session for this job.' };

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

  revalidatePath('/studio/coach');
  if (applicationId) revalidatePath('/tracker');
  return { sessionId: session.id, plan, firstTurn: rowToTurn(firstTurn) };
}

// ─────────────────────────────────────────────────────────────── answer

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

  const plan = session.plan as unknown as CoachPlan;
  const questionTurns = turns.filter((t) => t.role === 'interviewer' && t.kind === 'question');
  const currentIndex = Math.max(0, questionTurns.length - 1);
  const lastQuestion = questionTurns[questionTurns.length - 1];
  const priorFollowups = lastQuestion
    ? turns.filter((t) => t.role === 'interviewer' && t.kind === 'followup' && t.idx > lastQuestion.idx).length
    : 0;

  const result = await nextTurn({ plan, currentIndex, priorFollowups, answerText: text });
  const currentQuestion = plan.questions[currentIndex];
  const baseIdx = nextIdxOf(turns);
  const done = result.decision.kind === 'end';
  const isFollowup =
    result.decision.kind === 'followup_incident' ||
    result.decision.kind === 'followup_result' ||
    result.decision.kind === 'followup_concise';

  const rows: TurnInsert[] = [
    {
      session_id: sessionId,
      user_id: user.id,
      idx: baseIdx,
      role: 'candidate',
      kind: 'answer',
      question_id: currentQuestion?.id ?? null,
      text,
      classification: result.classification as unknown as Json,
    },
  ];
  if (!done) {
    rows.push({
      session_id: sessionId,
      user_id: user.id,
      idx: baseIdx + 1,
      role: 'interviewer',
      kind: isFollowup ? 'followup' : 'question',
      question_id: result.nextQuestionId,
      text: result.interviewerText,
    });
  }

  const { data: inserted, error } = await supabase.from('coach_turns').insert(rows).select('*');
  if (error) return { error: 'Could not record the answer. Please try again.' };

  await supabase
    .from('coach_sessions')
    .update({ turn_count: session.turn_count + rows.length })
    .eq('id', sessionId)
    .eq('user_id', user.id);

  revalidatePath('/studio/coach');
  if (session.application_id) revalidatePath('/tracker');

  const interviewerRow = inserted?.find((t) => t.role === 'interviewer');
  return {
    interviewerTurn: done || !interviewerRow ? null : rowToTurn(interviewerRow),
    classification: result.classification,
    done,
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

  const briefLoaded = session.job_id ? await loadCoachBrief(supabase, user.id, session.job_id) : null;
  const feedback: SessionFeedback =
    briefLoaded && !('error' in briefLoaded)
      ? await scoreSession(briefLoaded.brief, plan, turns, briefLoaded.resumeText)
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
  return { id: data.id };
}
