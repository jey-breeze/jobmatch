/**
 * `npm run coach-eval` — measure how well the classifier agrees with a
 * hand-labeled fixture set. This is the week-4 gate from the build plan: the
 * content rubric only counts if `classifyAnswer` can actually tell a real story
 * from a pseudo-story from a self-description. If it cannot, no amount of
 * scoring or voice work rescues it, so this is the kill criterion that must pass
 * before Phase 2 begins.
 *
 * It loads worker/fixtures/coach-answers.json, runs the real Haiku classifier on
 * every answer, and prints a confusion matrix, overall agreement, and per-label
 * precision and recall. It exits non-zero when overall agreement is below --min
 * (default 0.85) OR when self_description recall is below 0.9 — self-description
 * is the class the pushback depends on, so its recall carries its own floor.
 *
 * This script is deliberately NOT part of `npm test`: it calls the live model,
 * costs money, and is non-deterministic. Run it by hand, and whenever
 * prompts/classify.ts or prompts/score.ts changes, re-run it and record the
 * number in docs/COACH-EVAL.md before merging.
 *
 * It needs ANTHROPIC_API_KEY. Because it imports the server-only LLM module, it
 * runs through Node with the `react-server` condition set (see the package.json
 * script) so `server-only` resolves to its empty build, exactly as Next does.
 *
 * Usage:
 *   npm run coach-eval                 # gate at 0.85 agreement
 *   npm run coach-eval -- --min 0.9    # stricter gate
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import type { AnswerClass, CoachQuestion } from '@/lib/types';
import { isLlmEnabled } from '@/lib/llm';
import { classifyAnswer } from '@/lib/coach/classify';
import { loadLocalEnv } from './env';

// The gold set only uses the three classes the rubric turns on; the model can
// still predict off_topic or no_answer, and those show up as their own columns.
const GOLD_CLASSES = ['story', 'pseudo_story', 'self_description'] as const;
const ALL_CLASSES: AnswerClass[] = ['story', 'pseudo_story', 'self_description', 'off_topic', 'no_answer'];

type GoldClass = (typeof GOLD_CLASSES)[number];

/** The floor self-description recall must clear — the class the pushback needs. */
const SELF_DESC_MIN_RECALL = 0.9;

const FixtureSchema = z.object({
  id: z.string(),
  question: z.string(),
  answer: z.string(),
  label: z.enum(GOLD_CLASSES),
  hasResult: z.boolean(),
});
const FileSchema = z.object({
  answers: z.array(FixtureSchema),
});
type Fixture = z.infer<typeof FixtureSchema>;

/** How many classifier calls to run at once. Small, to stay clear of rate limits. */
const CONCURRENCY = 6;

function parseMin(argv: string[]): number {
  const i = argv.indexOf('--min');
  if (i === -1) return 0.85;
  const raw = Number.parseFloat(argv[i + 1] ?? '');
  if (!Number.isFinite(raw) || raw < 0 || raw > 1) {
    throw new Error(`--min must be a number between 0 and 1, got "${argv[i + 1] ?? ''}"`);
  }
  return raw;
}

/** classifyAnswer only reads question.text, but the type wants a whole question. */
function questionFor(f: Fixture): CoachQuestion {
  return { id: f.id, text: f.question, source: 'classic', targets: null, competency: null, expectStory: true };
}

async function pooled<T>(items: T[], size: number, task: (item: T, index: number) => Promise<void>): Promise<void> {
  let cursor = 0;
  const workers = Array.from({ length: Math.min(size, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor++;
      await task(items[index], index);
    }
  });
  await Promise.all(workers);
}

function pct(n: number): string {
  return `${(100 * n).toFixed(1)}%`;
}

async function main(argv: string[]): Promise<void> {
  const min = parseMin(argv);
  loadLocalEnv();

  if (!isLlmEnabled()) {
    // With no key classifyAnswer returns the safe "story" default for every
    // answer, so the eval would be measuring nothing. Fail loudly instead of
    // printing a meaningless agreement number.
    console.error(
      '[coach-eval] ANTHROPIC_API_KEY is not set. The eval calls the real classifier; ' +
        'set the key (it is read from .env.local locally) and re-run.',
    );
    process.exitCode = 1;
    return;
  }

  const path = fileURLToPath(new URL('./fixtures/coach-answers.json', import.meta.url));
  const parsed = FileSchema.parse(JSON.parse(readFileSync(path, 'utf8')));
  const fixtures = parsed.answers;
  console.log(`[coach-eval] loaded ${fixtures.length} fixtures — classifying at concurrency ${CONCURRENCY}\n`);

  const predictions = new Array<AnswerClass>(fixtures.length);
  const resultFlags = new Array<boolean>(fixtures.length);
  await pooled(fixtures, CONCURRENCY, async (f, i) => {
    const c = await classifyAnswer(questionFor(f), f.answer);
    predictions[i] = c.class;
    resultFlags[i] = c.hasResult;
  });

  // Confusion matrix: rows are the gold label, columns the predicted class.
  const matrix = new Map<GoldClass, Map<AnswerClass, number>>();
  for (const g of GOLD_CLASSES) matrix.set(g, new Map(ALL_CLASSES.map((c) => [c, 0])));

  let correct = 0;
  let resultCorrect = 0;
  const mismatches: { id: string; gold: GoldClass; got: AnswerClass }[] = [];
  fixtures.forEach((f, i) => {
    const got = predictions[i];
    matrix.get(f.label)!.set(got, (matrix.get(f.label)!.get(got) ?? 0) + 1);
    if (got === f.label) correct++;
    else mismatches.push({ id: f.id, gold: f.label, got });
    if (resultFlags[i] === f.hasResult) resultCorrect++;
  });

  const agreement = correct / fixtures.length;

  // ---- report ----
  const colW = 18;
  const head = ['gold \\ pred'.padEnd(colW), ...ALL_CLASSES.map((c) => c.padStart(colW))].join('');
  console.log(head);
  for (const g of GOLD_CLASSES) {
    const row = matrix.get(g)!;
    console.log([g.padEnd(colW), ...ALL_CLASSES.map((c) => String(row.get(c) ?? 0).padStart(colW))].join(''));
  }

  console.log('\nper-label precision / recall');
  const recalls = new Map<GoldClass, number>();
  for (const g of GOLD_CLASSES) {
    const tp = matrix.get(g)!.get(g) ?? 0;
    const goldTotal = fixtures.filter((f) => f.label === g).length;
    const predTotal = fixtures.reduce((n, _f, i) => n + (predictions[i] === g ? 1 : 0), 0);
    const precision = predTotal === 0 ? 1 : tp / predTotal;
    const recall = goldTotal === 0 ? 1 : tp / goldTotal;
    recalls.set(g, recall);
    console.log(`  ${g.padEnd(16)} precision ${pct(precision).padStart(6)}   recall ${pct(recall).padStart(6)}   (n=${goldTotal})`);
  }

  if (mismatches.length > 0) {
    console.log('\nmisclassified');
    for (const m of mismatches) console.log(`  ${m.id.padEnd(14)} gold ${m.gold.padEnd(16)} -> ${m.got}`);
  }

  const selfDescRecall = recalls.get('self_description') ?? 0;
  console.log('');
  console.log(`overall agreement          ${pct(agreement)}  (threshold ${pct(min)})`);
  console.log(`self_description recall     ${pct(selfDescRecall)}  (threshold ${pct(SELF_DESC_MIN_RECALL)})`);
  console.log(`hasResult agreement         ${pct(resultCorrect / fixtures.length)}  (informational)`);

  const agreementPass = agreement >= min;
  const recallPass = selfDescRecall >= SELF_DESC_MIN_RECALL;
  if (agreementPass && recallPass) {
    console.log('\n[coach-eval] PASS');
  } else {
    console.log('\n[coach-eval] FAIL');
    if (!agreementPass) console.log(`  overall agreement ${pct(agreement)} is below the ${pct(min)} gate`);
    if (!recallPass) console.log(`  self_description recall ${pct(selfDescRecall)} is below the ${pct(SELF_DESC_MIN_RECALL)} gate`);
    console.log('  Fix prompts/classify.ts before any voice work begins (week-4 kill criterion).');
    process.exitCode = 1;
  }
}

main(process.argv.slice(2)).catch((err) => {
  console.error('[coach-eval] failed:', err);
  process.exitCode = 1;
});
