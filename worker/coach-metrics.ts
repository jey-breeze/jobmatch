/**
 * `npm run coach-metrics -- --weeks N` — the interview coach's beta
 * instrumentation, as an admin worker script (rare, service-key-only maintenance
 * belongs in worker/, never a page — see docs/ROADMAP.md).
 *
 * THE DENOMINATOR. Adoption is measured against ELIGIBLE users, never the whole
 * user base: a user is eligible in a week only if they had an application reach
 * the interview stage that week. Someone who never got an interview cannot
 * "fail to practice", so counting them would understate adoption. Session-level
 * ratios (completion, voice share, retry) are over the sessions themselves.
 *
 * Per ISO week it reports: eligible_users, coach_users, sessions started /
 * completed / completion_rate, voice_share, retry_rate, improvement (share of
 * retries that got more specific, or held class and got shorter), stories_saved,
 * sessions_per_coach_user p50/p90, abandoned (active > 24h), perceived latency
 * p50/p95, and a labeled cost_estimate.
 *
 * Cost model mirrors coach_cost.py from the build plan and is an ESTIMATE:
 *   candidate seconds * $0.0000111  (Groq Whisper turbo, $0.04/hour)
 * + interviewer characters * $0.00003 (Deepgram Aura-2)
 * + $0.13 flat per session (Haiku turn calls + Sonnet scoring).
 *
 * Prints a table and also writes worker/out/coach-metrics-<date>.json.
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/db';
import { getWorkerClient } from './env';

const DAY_MS = 86_400_000;
const ABANDON_MS = DAY_MS; // active longer than this counts as abandoned

// Cost constants (see coach_cost.py in the build plan).
const WHISPER_PER_SECOND = 0.0000111;
const AURA_PER_CHAR = 0.00003;
const FLAT_PER_SESSION = 0.13;

const CLASS_RANK: Record<string, number> = { self_description: 0, pseudo_story: 1, story: 2 };

function parseWeeks(argv: string[]): number {
  const i = argv.indexOf('--weeks');
  if (i === -1) return 4;
  const n = Number.parseInt(argv[i + 1] ?? '', 10);
  return Number.isFinite(n) && n > 0 ? n : 4;
}

/** ISO-8601 week key, e.g. "2026-W38". UTC. */
function isoWeekKey(date: Date): string {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const day = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - day + 3); // Thursday of this week
  const firstThursday = d.getTime();
  d.setUTCMonth(0, 1);
  if (d.getUTCDay() !== 4) d.setUTCMonth(0, 1 + ((4 - d.getUTCDay() + 7) % 7));
  const week = 1 + Math.round((firstThursday - d.getTime()) / (7 * DAY_MS));
  return `${new Date(firstThursday).getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

/** Monday 00:00 UTC of the ISO week containing `date`. */
function isoWeekStart(date: Date): Date {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const day = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - day);
  return d;
}

function percentile(values: number[], p: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(1, Math.ceil((p / 100) * sorted.length)) - 1];
}

const asClassification = (j: unknown): { class?: string; wordCount?: number } => (j ?? {}) as { class?: string; wordCount?: number };

interface WeekMetrics {
  week: string;
  eligible_users: number;
  coach_users: number;
  sessions_started: number;
  sessions_completed: number;
  completion_rate: number | null;
  voice_share: number | null;
  retry_rate: number | null;
  improvement: number | null;
  stories_saved: number;
  sessions_per_coach_user_p50: number | null;
  sessions_per_coach_user_p90: number | null;
  abandoned: number;
  perceived_p50_ms: number | null;
  perceived_p95_ms: number | null;
  cost_estimate_usd: number;
}

async function main(): Promise<void> {
  const weeks = parseWeeks(process.argv.slice(2));
  const supabase: SupabaseClient<Database> = getWorkerClient();
  const now = new Date();

  // The N most recent ISO weeks, oldest first, and the window they span.
  const weekKeys: string[] = [];
  for (let i = weeks - 1; i >= 0; i--) {
    const key = isoWeekKey(new Date(now.getTime() - i * 7 * DAY_MS));
    if (!weekKeys.includes(key)) weekKeys.push(key);
  }
  const windowStart = isoWeekStart(new Date(now.getTime() - (weeks - 1) * 7 * DAY_MS)).toISOString();

  const [{ data: events }, { data: apps }, { data: sessions }, { data: turns }, { data: stories }] =
    await Promise.all([
      supabase
        .from('application_events')
        .select('user_id, to_stage, changed_at')
        .eq('to_stage', 'interview')
        .gte('changed_at', windowStart),
      supabase.from('applications').select('user_id, stage, created_at').gte('created_at', windowStart),
      supabase
        .from('coach_sessions')
        .select('id, user_id, mode, status, created_at, completed_at')
        .gte('created_at', windowStart),
      supabase
        .from('coach_turns')
        .select('session_id, role, kind, text, duration_ms, perceived_ms, classification, question_id')
        .gte('created_at', windowStart),
      supabase.from('coach_stories').select('user_id, created_at').gte('created_at', windowStart),
    ]);

  // Eligible users per week: entered interview that week (events), plus a
  // fallback for interview-stage applications with no event history.
  const eligibleByWeek = new Map<string, Set<string>>();
  const addEligible = (week: string, userId: string) => {
    const set = eligibleByWeek.get(week) ?? new Set<string>();
    set.add(userId);
    eligibleByWeek.set(week, set);
  };
  for (const e of events ?? []) addEligible(isoWeekKey(new Date(e.changed_at)), e.user_id);
  for (const a of apps ?? []) {
    if (a.stage === 'interview') addEligible(isoWeekKey(new Date(a.created_at)), a.user_id);
  }

  // Turns grouped by session, for cost, retries, and improvement.
  const turnsBySession = new Map<string, NonNullable<typeof turns>>();
  for (const t of turns ?? []) {
    const list = turnsBySession.get(t.session_id) ?? [];
    list.push(t);
    turnsBySession.set(t.session_id, list);
  }

  // Bucket sessions by week.
  const sessionsByWeek = new Map<string, NonNullable<typeof sessions>>();
  for (const s of sessions ?? []) {
    const wk = isoWeekKey(new Date(s.created_at));
    const list = sessionsByWeek.get(wk) ?? [];
    list.push(s);
    sessionsByWeek.set(wk, list);
  }

  const storiesByWeek = new Map<string, number>();
  for (const s of stories ?? []) {
    const wk = isoWeekKey(new Date(s.created_at));
    storiesByWeek.set(wk, (storiesByWeek.get(wk) ?? 0) + 1);
  }

  const rows: WeekMetrics[] = weekKeys.map((week) => {
    const eligible = eligibleByWeek.get(week) ?? new Set<string>();
    const weekSessions = sessionsByWeek.get(week) ?? [];

    const started = weekSessions.length;
    const completed = weekSessions.filter((s) => s.status === 'completed').length;
    const voice = weekSessions.filter((s) => s.mode === 'voice').length;

    const coachUsers = new Set(weekSessions.map((s) => s.user_id).filter((u) => eligible.has(u)));

    // sessions per coach user (over eligible users who practiced).
    const perUser = new Map<string, number>();
    for (const s of weekSessions) if (coachUsers.has(s.user_id)) perUser.set(s.user_id, (perUser.get(s.user_id) ?? 0) + 1);
    const perUserCounts = [...perUser.values()];

    // retries + improvement + latency + cost, over this week's sessions.
    let sessionsWithRetry = 0;
    let retryCount = 0;
    let improved = 0;
    let abandoned = 0;
    const perceived: number[] = [];
    let cost = 0;

    for (const s of weekSessions) {
      const st = turnsBySession.get(s.id) ?? [];
      if (s.status === 'active' && now.getTime() - new Date(s.created_at).getTime() > ABANDON_MS) abandoned++;

      let candidateSeconds = 0;
      let interviewerChars = 0;
      let hasRetry = false;
      // First answer per question, for improvement comparison.
      const firstAnswer = new Map<string, { class?: string; wordCount?: number }>();
      for (const t of st) {
        if (t.perceived_ms !== null && t.perceived_ms !== undefined) perceived.push(t.perceived_ms);
        if (t.role === 'candidate') {
          if (t.duration_ms) candidateSeconds += t.duration_ms / 1000;
          if (t.kind === 'answer' && t.question_id && !firstAnswer.has(t.question_id)) {
            firstAnswer.set(t.question_id, asClassification(t.classification));
          }
        }
        if (t.role === 'interviewer') interviewerChars += (t.text ?? '').length;
      }
      for (const t of st) {
        if (t.role === 'candidate' && t.kind === 'retry') {
          hasRetry = true;
          retryCount++;
          const orig = t.question_id ? firstAnswer.get(t.question_id) : undefined;
          const retryC = asClassification(t.classification);
          if (orig) {
            const oRank = CLASS_RANK[orig.class ?? ''] ?? -1;
            const rRank = CLASS_RANK[retryC.class ?? ''] ?? -1;
            const shorter =
              rRank === oRank && (retryC.wordCount ?? Infinity) < (orig.wordCount ?? 0);
            if (rRank > oRank || shorter) improved++;
          }
        }
      }
      if (hasRetry) sessionsWithRetry++;
      cost += candidateSeconds * WHISPER_PER_SECOND + interviewerChars * AURA_PER_CHAR + FLAT_PER_SESSION;
    }

    return {
      week,
      eligible_users: eligible.size,
      coach_users: coachUsers.size,
      sessions_started: started,
      sessions_completed: completed,
      completion_rate: started > 0 ? completed / started : null,
      voice_share: started > 0 ? voice / started : null,
      retry_rate: completed > 0 ? sessionsWithRetry / completed : null,
      improvement: retryCount > 0 ? improved / retryCount : null,
      stories_saved: storiesByWeek.get(week) ?? 0,
      sessions_per_coach_user_p50: percentile(perUserCounts, 50),
      sessions_per_coach_user_p90: percentile(perUserCounts, 90),
      abandoned,
      perceived_p50_ms: percentile(perceived, 50),
      perceived_p95_ms: percentile(perceived, 95),
      cost_estimate_usd: Math.round(cost * 100) / 100,
    };
  });

  // ---- print ----
  const pct = (n: number | null) => (n === null ? '  —  ' : `${(100 * n).toFixed(0)}%`);
  const num = (n: number | null) => (n === null ? '—' : String(n));
  console.log('[coach-metrics] Adoption is over ELIGIBLE users (entered interview that week), never all users.\n');
  for (const r of rows) {
    console.log(`── ${r.week} ─────────────────────────────`);
    console.log(`  eligible users        ${r.eligible_users}`);
    console.log(`  coach users           ${r.coach_users}  (${r.eligible_users > 0 ? pct(r.coach_users / r.eligible_users) : '—'} of eligible)`);
    console.log(`  sessions started      ${r.sessions_started}   completed ${r.sessions_completed}   completion ${pct(r.completion_rate)}`);
    console.log(`  voice share           ${pct(r.voice_share)}`);
    console.log(`  retry rate            ${pct(r.retry_rate)}   improvement ${pct(r.improvement)}`);
    console.log(`  stories saved         ${r.stories_saved}`);
    console.log(`  sessions/coach user   p50 ${num(r.sessions_per_coach_user_p50)}   p90 ${num(r.sessions_per_coach_user_p90)}`);
    console.log(`  abandoned (>24h)      ${r.abandoned}`);
    console.log(`  perceived latency     p50 ${num(r.perceived_p50_ms)}ms   p95 ${num(r.perceived_p95_ms)}ms`);
    console.log(`  cost estimate         $${r.cost_estimate_usd.toFixed(2)}  (estimate; model per coach_cost.py)`);
    console.log('');
  }

  // ---- write ----
  const outDir = fileURLToPath(new URL('./out', import.meta.url));
  mkdirSync(outDir, { recursive: true });
  const date = now.toISOString().slice(0, 10);
  const outPath = `${outDir}/coach-metrics-${date}.json`;
  writeFileSync(
    outPath,
    JSON.stringify(
      { generatedAt: now.toISOString(), weeks, denominator: 'eligible_users (entered interview that week)', rows },
      null,
      2,
    ),
  );
  console.log(`[coach-metrics] wrote ${outPath}`);
}

main().catch((err) => {
  console.error('[coach-metrics] failed:', err);
  process.exitCode = 1;
});
