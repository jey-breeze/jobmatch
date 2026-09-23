/**
 * `npm run coach-latency` — the week-6 latency gate for the voice coach.
 *
 * Reads coach_turns from the last 7 days and reports two things:
 *   - latency_ms (the server's decision time) p50/p95 for interviewer turns,
 *     split by decision kind (advance vs follow-up);
 *   - perceived_ms (the wait the user actually felt, stop-tap to first audio)
 *     p50/p95, split the same way by looking at the interviewer turn each answer
 *     followed.
 * It also prints the completion rate of started voice sessions.
 *
 * The gate: perceived wait on advance turns at or below 3s p50 and 6s p95, and
 * voice-session completion at or above 40%. Turn-based tolerates far more than
 * the full-duplex 800ms figure in the plan, which does not apply here.
 *
 * The worker reads across all users with the service-role client, so it never
 * needs a voice key and touches no LLM module — plain tsx runs it.
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/db';
import { getWorkerClient } from './env';

const WINDOW_DAYS = 7;
const PERCEIVED_P50_GATE_MS = 3000;
const PERCEIVED_P95_GATE_MS = 6000;
const COMPLETION_GATE = 0.4;

type TurnRow = {
  session_id: string;
  idx: number;
  role: string;
  kind: string;
  latency_ms: number | null;
  perceived_ms: number | null;
};

/** Nearest-rank percentile over a copy of the samples. Null when empty. */
function percentile(values: number[], p: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.max(1, Math.ceil((p / 100) * sorted.length));
  return sorted[rank - 1];
}

function fmt(ms: number | null): string {
  return ms === null ? '   —  ' : `${ms}ms`.padStart(6);
}

function report(label: string, values: number[]): void {
  const p50 = percentile(values, 50);
  const p95 = percentile(values, 95);
  console.log(`  ${label.padEnd(22)} n=${String(values.length).padStart(4)}   p50 ${fmt(p50)}   p95 ${fmt(p95)}`);
}

async function main(): Promise<void> {
  const supabase: SupabaseClient<Database> = getWorkerClient();
  const since = new Date(Date.now() - WINDOW_DAYS * 86_400_000).toISOString();

  const { data: turns, error } = await supabase
    .from('coach_turns')
    .select('session_id, idx, role, kind, latency_ms, perceived_ms')
    .gte('created_at', since)
    .order('session_id', { ascending: true })
    .order('idx', { ascending: true });
  if (error) {
    console.error('[coach-latency] failed to read coach_turns:', error.message);
    process.exitCode = 1;
    return;
  }

  const rows = (turns ?? []) as TurnRow[];

  // ---- server decision latency, by interviewer decision kind ----
  const latencyAdvance: number[] = [];
  const latencyFollowup: number[] = [];
  for (const t of rows) {
    if (t.role !== 'interviewer' || t.latency_ms === null) continue;
    if (t.kind === 'question') latencyAdvance.push(t.latency_ms);
    else if (t.kind === 'followup') latencyFollowup.push(t.latency_ms);
  }

  // ---- perceived wait, classified by the interviewer turn each answer followed ----
  const bySession = new Map<string, TurnRow[]>();
  for (const t of rows) {
    const list = bySession.get(t.session_id) ?? [];
    list.push(t);
    bySession.set(t.session_id, list);
  }
  const perceivedAdvance: number[] = [];
  const perceivedFollowup: number[] = [];
  for (const list of bySession.values()) {
    // Already ordered by idx from the query.
    for (let i = 0; i < list.length; i++) {
      const t = list[i];
      if (t.role !== 'candidate' || t.perceived_ms === null) continue;
      // The interviewer line this answer responded to is the nearest earlier
      // interviewer turn in the session.
      let preceding: TurnRow | null = null;
      for (let j = i - 1; j >= 0; j--) {
        if (list[j].role === 'interviewer') {
          preceding = list[j];
          break;
        }
      }
      if (!preceding) continue;
      if (preceding.kind === 'question') perceivedAdvance.push(t.perceived_ms);
      else if (preceding.kind === 'followup') perceivedFollowup.push(t.perceived_ms);
    }
  }

  // ---- voice-session completion ----
  const { data: sessions } = await supabase
    .from('coach_sessions')
    .select('status')
    .eq('mode', 'voice')
    .gte('created_at', since);
  const voiceSessions = sessions ?? [];
  const completed = voiceSessions.filter((s) => s.status === 'completed').length;
  const completionRate = voiceSessions.length > 0 ? completed / voiceSessions.length : null;

  // ---- report ----
  console.log(`[coach-latency] last ${WINDOW_DAYS} days\n`);
  console.log('server decision latency (latency_ms)');
  report('advance', latencyAdvance);
  report('follow-up', latencyFollowup);
  console.log('\nperceived wait, stop-tap to first audio (perceived_ms)');
  report('advance', perceivedAdvance);
  report('follow-up', perceivedFollowup);

  const pAdv50 = percentile(perceivedAdvance, 50);
  const pAdv95 = percentile(perceivedAdvance, 95);
  console.log('');
  console.log(
    `voice-session completion   ${completionRate === null ? '—' : `${(100 * completionRate).toFixed(0)}%`} ` +
      `(${completed}/${voiceSessions.length}, gate ${(100 * COMPLETION_GATE).toFixed(0)}%)`,
  );

  // ---- gate ----
  const gaps: string[] = [];
  if (pAdv50 === null || pAdv95 === null) {
    gaps.push('no perceived-wait samples for advance turns yet — run real voice sessions first');
  } else {
    if (pAdv50 > PERCEIVED_P50_GATE_MS) gaps.push(`advance perceived p50 ${pAdv50}ms exceeds ${PERCEIVED_P50_GATE_MS}ms`);
    if (pAdv95 > PERCEIVED_P95_GATE_MS) gaps.push(`advance perceived p95 ${pAdv95}ms exceeds ${PERCEIVED_P95_GATE_MS}ms`);
  }
  if (completionRate !== null && completionRate < COMPLETION_GATE) {
    gaps.push(`voice completion ${(100 * completionRate).toFixed(0)}% is below ${(100 * COMPLETION_GATE).toFixed(0)}%`);
  }

  if (gaps.length === 0 && pAdv50 !== null) {
    console.log('\n[coach-latency] PASS');
  } else if (pAdv50 === null) {
    console.log('\n[coach-latency] no data — gate not evaluated');
  } else {
    console.log('\n[coach-latency] BELOW GATE');
    for (const g of gaps) console.log(`  - ${g}`);
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error('[coach-latency] failed:', err);
  process.exitCode = 1;
});
