# Coach classifier eval

The interview coach pushes back on weak answers only when it can reliably tell a
real **story** from a **pseudo-story** (a generic "how I usually handle it") from
a **self-description** (a bare trait claim). If that classification is unreliable,
the whole content rubric is theater. This eval is the gate that proves it is not.

It is the **week-4 kill criterion** from the build plan: it must pass before any
Phase 2 (voice) work begins. If it fails, the fix is the classify prompt, not the
gate.

## Run it

```bash
npm run coach-eval            # gate at 0.85 overall agreement
npm run coach-eval -- --min 0.9   # stricter
```

It needs `ANTHROPIC_API_KEY` (read from `.env.local` locally). It calls the real
Haiku classifier on all 50 fixtures, so it costs a few cents and is **not** part
of `npm test`. It runs Node with the `react-server` condition so the server-only
LLM module resolves the same way it does under Next.

The script prints a confusion matrix (gold label x predicted class), overall
agreement, and per-label precision and recall, then exits non-zero if either
gate below is missed.

## The gates

- **Overall agreement `>= 0.85`** (`--min`, default 0.85).
- **`self_description` recall `>= 0.9`.** Self-description is the class the
  pushback depends on: a self-description the classifier calls a story is an
  answer the coach lets slide. Its recall carries its own floor, hard-coded in
  `worker/coach-eval.ts`.

## Current numbers

Measured on the **unreviewed** starter fixtures (see below). Re-run and update
this section whenever the fixtures or the classify prompt change.

| Metric | Value | Gate |
| --- | --- | --- |
| Overall agreement | 100.0% | 0.85 |
| story precision / recall | 100.0% / 100.0% | - |
| pseudo_story precision / recall | 100.0% / 100.0% | - |
| self_description precision / recall | 100.0% / 100.0% | 0.90 recall |
| hasResult agreement | 76.0% | informational |

_Last run: 2026-09-23, `claude-haiku-4-5`, on the starter labels below (re-run for the Step 21 pilot checklist; unchanged)._

`hasResult` is reported for information only and does not gate: the fixtures
carry it so a future turn-engine eval can use it, but the rubric gate is about
the class, not the result flag.

## The fixtures are not yet ground truth

`worker/fixtures/coach-answers.json` is a **starter set written by Claude**, not a
reviewed gold set. The 100% above says the classifier agrees with those first-pass
labels, which is weaker than it looks: the answers were written to sit clearly
inside one class. **Jesse must read every entry and relabel by hand**, and add or
swap in harder, more ambiguous real answers, before this number is trusted as the
kill criterion. The file header says the same.

Mix in the current file: 20 stories, 15 pseudo-stories, 15 self-descriptions,
with at least 10 deliberately hard (stories with no result, pseudo-stories that
name a company but describe no incident, self-descriptions containing a number).

## The rule

**Any change to `src/lib/coach/prompts/classify.ts` or
`src/lib/coach/prompts/score.ts` must re-run `npm run coach-eval` and record the
new agreement number in this file in the same PR.** The prompts and this number
move together, or the gate means nothing.
