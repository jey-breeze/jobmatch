# Interview coach pilot checklist

The things that are not code. This is the pre-launch gate for the coach beta.
Boxes marked done are done in this PR; boxes marked **owner: Jesse** need an
external dashboard or a credential and cannot be done from the repo — do them
before inviting anyone.

## Checklist

- [x] **Per-user daily LLM cap for the coach.** `COACH_DAILY_CALL_CAP = 40` added
  to `src/lib/matching/llmBudget.ts` and claimed against the shared per-user
  daily counter in `advanceAndPersist` (both the text and voice answer paths)
  and in `endSession`. When it is spent a turn advances on the deterministic
  path and a session ends unscored, rather than the coach failing. (`retryAnswer`
  is left uncapped: it is user-initiated from the feedback screen and low volume.)

- [x] **Re-run `npm run coach-eval` and record the number.** Done: overall
  agreement 100%, self-description recall 100% on the starter fixtures, recorded
  in `docs/COACH-EVAL.md`. The fixtures are still the unreviewed starter set —
  the standing task to hand-review and relabel them stays open there.

- [x] **DEPLOY.md updated** with the microphone Permissions-Policy change and the
  two new voice keys.

- [x] **ROADMAP.md notes added** — the MCP-applied migrations gap, and full-duplex
  voice under Deferred with its trigger.

- [ ] **owner: Jesse — Spend alerts and hard caps** on Anthropic, Groq, and
  Deepgram, each with a hard monthly cap at 3x the expected beta cost from
  `npm run coach-metrics`. Cannot be set from the repo (provider billing
  dashboards). The `cost_estimate` column from coach-metrics is the input; at
  current usage it is a few dollars a week, so a low absolute cap is safe.

- [ ] **owner: Jesse — Rotate the exposed credentials** noted in the August
  project state: the Supabase service-role key and the GitHub PAT, if not already
  rotated. These are not in the repo and cannot be rotated from it.

## Cohort staging

Who gets invited when. This is invitation timing, not a feature flag — kept here,
in the repo, not in the database, so there is one honest record of who is in and
why. Order and dates:

- **Second-years — November.** They are interviewing now; the coach is most
  useful to them and their feedback is the sharpest signal for the rubric.
- **First-years — late December.** After the second-year cohort has shaken out
  the obvious problems, and ahead of their spring recruiting.
- **Friends and family — throughout.** Useful for smoke-testing the flow, but
  **excluded from rubric tuning**: they are not the target user and their answers
  should not move the classifier or the scoring prompt.
