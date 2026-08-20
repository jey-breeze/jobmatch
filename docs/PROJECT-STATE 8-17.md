# JobMatch — Project State

**A living reference document, current as of 2026-08-17.** Written to be dropped
into a Claude Project's knowledge so any new conversation has full context on
what this app is, how it's built, and what's actually running in production —
without re-deriving it from scratch. Update it (or ask Claude to) whenever a
major section of work lands.

---

## 1. What JobMatch is

A personal job-matching webapp, currently serving one real user. It aggregates
job listings from many sources into one deduplicated global pool, learns what
that user wants from their ongoing accept/reject decisions, and shows every
job with a 0–100 match score plus a plain-English "why this matched."

The product bet: most job boards make you search. This one is meant to be a
feed you *triage* — jobs already found, already scored, already filtered for
obvious junk (staffing agencies, reposts, dead boards) before you ever see
them.

It's built to eventually support more than one user (see §3 below), even
though only one account exists today.

---

## 2. Stack

| Layer | Choice |
|---|---|
| Framework | Next.js **16** (App Router), TypeScript, `src/` dir |
| Styling | Tailwind **v4** (CSS-first config, no `tailwind.config.js`) |
| Database / Auth | Supabase (Postgres + Auth + RLS + Storage) |
| Hosting | Vercel (webapp), Vercel Cron (fallback ingestion trigger) |
| Scheduled jobs | **GitHub Actions** (primary ingestion + discovery — see §5) |
| LLM | Claude API — resume parsing, cold-start scoring (fully optional) |
| Testing | Vitest, 141 tests, no network/DB access in tests |

Two separate codebases share one repo:

- **`src/`** — the Next.js webapp. Deployed to Vercel.
- **`worker/`** — a standalone Node/TypeScript process. Runs only in GitHub
  Actions (`tsx worker/*.ts`, no Next.js runtime). Excluded from the Vercel
  build via `.vercelignore`. This split exists because Vercel's Hobby-tier
  cron caps execution around 60 seconds / ~250 jobs — nowhere near enough for
  ingesting thousands of listings from ~100 companies. GitHub Actions has no
  such ceiling (30-minute job timeout, generous free tier).

---

## 3. Non-negotiable design principles

These are load-bearing — every piece of work below was built to respect them,
and any future work should be too.

1. **Multi-tenant from day one.** Only one account exists, but nothing may
   assume that. No hardcoded user ids. Every user-owned table is scoped by
   `user_id`, enforced both in application queries and via Postgres RLS.
2. **`jobs` is a GLOBAL table.** One deduplicated pool of listings, shared
   across all (eventual) tenants, written only by the service-role worker.
   The per-user surface is `job_matches` — one row per (user, job) holding
   that user's score. `jobs` never gets a `user_id` column.
3. **`decisions` is an append-only event log.** Every approve/deny/save/apply
   is a new row, never an update or delete — the learning layer trains on
   full history. Current status is *derived*, read from the `job_feed` view,
   never recomputed ad hoc.
4. **Every LLM call is guarded.** `ANTHROPIC_API_KEY` may be absent. Any code
   path calling Claude checks `isLlmEnabled()` first and falls back to a
   deterministic path. The app is fully functional with zero LLM spend.
5. **Types live in one place** (`src/lib/types.ts`). No redeclaring domain
   shapes, no widening to `any`.

---

## 4. Architecture: webapp vs. worker

This is the single biggest structural decision made this cycle, and it's
worth understanding clearly.

**The worker owns *finding* and *fetching* jobs.** It runs on a schedule in
GitHub Actions, with no awareness of any individual user:

- **`discover`** (weekly) — finds new companies to pull from by crawling the
  open web (Common Crawl — see §7), validates their job boards are real and
  live, filters out staffing agencies, and — if legitimate — turns them into
  a global job source.
- **`ingest`** (daily) — fetches every active global job source through the
  existing per-platform adapters, fills the shared `jobs` table, and closes
  out listings that have gone stale.

**The webapp owns *scoring* — turning jobs into a personalized feed.**
Nothing in the worker touches `job_matches`. A user's feed is populated by:

- The daily Vercel Cron hitting `/api/cron/ingest` (which, despite the name,
  now really just triggers scoring for every onboarded user), or
- The **"Refresh feed"** button on `/feed`, which scores on demand.

This split — worker fetches globally, webapp scores personally — is what
makes the multi-tenant principle (§3.1) hold up structurally: adding a
second user costs zero extra ingestion work, since the global pool already
exists. They just get their own scoring pass over it.

---

## 5. The matching engine

Two-stage scoring, unchanged by this cycle's work but worth documenting here
since everything else feeds it:

1. **Cold start.** A deterministic heuristic feature scorer runs first
   always. If `ANTHROPIC_API_KEY` is set, a Claude call refines it. Either
   way this stage never requires the LLM to function.
2. **Learned refinement.** Every decision (`applied` > `approve` > `save` >
   `deny`, in that order of positive signal strength) nudges per-feature
   weights and per-token affinities for that user. The blend between
   cold-start and learned score ramps from 0 → 80% as decisions accumulate
   (`learnedBlend()` in `src/lib/matching/score.ts`), so early scores are
   trustworthy and later ones reflect actual behavior.

Scores are `0–100` integers. `job_matches.signals` always stores the full
feature vector and per-feature contributions so the UI can explain "why this
matched."

---

## 6. Data model (current)

| Table | Scope | Written by | Notes |
|---|---|---|---|
| `jobs` | global | worker (service role) only | Deduplicated via content-based `fingerprint` (company + title + coarsened location, sha256). `is_open` + `last_seen_at` track staleness (§8). |
| `job_sources` | global *or* per-user (`user_id` nullable) | worker (global) or user (personal, currently unused — see §9) | One row per board. `active` flag, adapter-specific `config` JSON. |
| `job_matches` | per-user | webapp scoring | One row per (user, job). Carries `score`, `reasoning`, `signals`, `scored_by`. |
| `decisions` | per-user | webapp (user actions) | **Append-only**, never updated/deleted. |
| `companies` | global | worker (discovery) | Discovered ATS boards. `ats_platform`, `ats_slug`, `resolution_status`, `review_status` (allowed / pending / blocked). |
| `agency_block_list` | global | admin (via review queue) | Seeded with 37 known staffing agencies; grows as admins block more. |
| `profiles` | per-user | webapp | Includes `is_admin` (trigger-protected, see §9.3). |
| `resumes`, `scoring_weights` | per-user | webapp | Resume parse results; per-user learned weights/affinities. |

`job_feed` is a **view**, not a table — it derives current status per job by
reading the latest decision, so nothing needs recomputing when a decision is
added.

---

## 7. Company discovery (new this cycle)

Nothing in the original build found companies — adapters just fetched
whatever board you told them about. This cycle added actual **discovery**:

1. **Harvest.** Query the [Common Crawl](https://commoncrawl.org) CDX index —
   a public archive of URLs crawled across the open web — for known ATS
   hosts (`boards.greenhouse.io`, `job-boards.greenhouse.io`,
   `jobs.lever.co`, `jobs.ashbyhq.com`). Extract the company slug from each
   matching URL.
2. **Filter known.** Skip anything already in `companies` — instant, an
   in-memory set lookup, not a network call, so this step doesn't slow down
   as the company list grows.
3. **Validate.** For each new candidate, hit the *real* ATS API
   (`boards-api.greenhouse.io`, `api.lever.co`, `api.ashbyhq.com`) to confirm
   the board is live, not a dead Common-Crawl-era URL.
4. **Classify (the agency gate).** Run the candidate through
   `src/lib/ingestion/agency-gate.ts`:
   - Match against `agency_block_list` (name / slug / domain) → `blocked`.
   - Suspicion heuristics (recruiter-ish naming, or high role count +
     incoherent job-category spread — the shape of a staffing agency, not a
     real employer) → `pending`, held for human review.
   - Otherwise → `allowed`.
5. **Promote.** Every `allowed` company is automatically turned into a
   global `job_source`, so the very next `ingest` run pulls its jobs.

**Throughput reality, worth remembering:** validation is deliberately
polite — a shared per-host rate limit of ~6–8 seconds between requests
(`worker/fetch.ts`), because these are real companies' APIs, not a scraping
target. That caps a single 30-minute GitHub Actions run at roughly **250
newly-validated companies**. This isn't a hard wall, though — already-known
companies are skipped instantly, so re-running discover (raising the
`limit_per_host` input for more candidates, or just re-running at the same
limit) always makes forward progress from where the last run left off.
Nothing already found is ever lost or re-processed.

**Known current gap:** Lever discovery has found exactly one board so far
(Palantir, hand-added, then promoted to global — see §9.2), versus 76
Greenhouse and 23 Ashby. This traces to Common Crawl's own index coverage,
not a bug — confirmed live by querying the CDX endpoint directly and seeing
it 504 intermittently for multiple hosts, not Lever specifically. Common
Crawl's CDX service was also observed to be broadly flaky (frequent 504s);
the discover pipeline was hardened to skip a failing host rather than abort
the entire run (fixed this cycle — see §9.5).

---

## 8. Open-roles staleness tracking (new this cycle)

Jobs don't announce when they close. `jobs` now carries `is_open` (boolean)
and `last_seen_at` (timestamp), updated every ingest run:

- A job present in a fresh fetch gets `last_seen_at` bumped.
- A job absent from **`DEFAULT_STALE_DAYS` (5) consecutive** ingest cycles
  gets `is_open` flipped to `false` via a `reconcile_open_jobs()` Postgres
  function.
- Scoring only considers `is_open = true` jobs for *new* matches.
- **Deliberate deviation from the literal spec**, flagged explicitly at the
  time: the `job_feed` view filters `where is_open OR <user has decided on
  it>`, not `is_open` alone. A strict `is_open` filter would silently erase
  a job from someone's "Applied" tab the moment the listing closed — exactly
  when they'd want the record most. This was a judgment call, not an
  oversight.

---

## 9. Everything else built this cycle, in order

### 9.1 — Reverted DB drift
An earlier, out-of-band change had replaced the job dedup fingerprint with
an **identity hash** (`sha256(source_type + external_id)`) instead of a
**content hash** (`company + title + coarsened location`). That broke
cross-source deduplication — the exact opposite of its purpose — so the
same job posted to two boards would show up twice. Confirmed live via
`pg_get_functiondef` before touching anything. Reverted: dropped the trigger
and functions entirely; content-based fingerprinting happens in application
code (`src/lib/ingestion/normalize.ts`) instead.

### 9.2 — Personal sources retired in favor of global
The old Settings → Sources page let a user hand-add a single board
(Greenhouse/Lever/Ashby/etc.) tied to their account only — invisible to the
worker, which only processes global sources. Three had been added by hand:
Vercel (Greenhouse), Palantir (Lever), Ramp (Ashby). All three were
**promoted to global** (so the worker keeps them forever) rather than
deleted — notably preserving the only Lever source in the system while
discovery hasn't found others (§7). Two disabled aggregator sources
(Remotive, RemoteOK) were removed outright — they're remote-job firehoses
that can't be filtered through the agency gate, which is exactly the kind of
noise this app is trying to avoid.

The Sources UI itself (add/list/delete) was deleted and replaced with a
single **"Refresh feed"** button directly on `/feed` — the webapp no longer
manages sources at all; that's fully the worker's job now.

*(Adapter code for Remotive/RemoteOK still exists in
`src/lib/ingestion/adapters/` — deliberately left in place since removing it
cascades into ~8 files including test fixtures, and it's unreachable dead
code now that nothing in the UI can add or list them. Flagged for a future
cleanup pass, not urgent.)*

### 9.3 — Agency filtering, review queue, admin access
Built the full gate described in §7, plus:

- `src/app/admin/review/` — a page listing `pending` companies with
  Allow/Block actions. Blocking also adds the agency to
  `agency_block_list` so it's auto-rejected in all future discovery runs.
- Admin-gating implemented via `profiles.is_admin` + an RLS-hidden
  `private.is_admin()` helper function.

**Two real security bugs were found and fixed here, both only because live
testing was used instead of trusting the SQL as written:**

1. `revoke update (is_admin) on public.profiles from authenticated` was a
   **silent no-op** — Supabase's default table-level grant covers all
   columns regardless of column-level revokes. Caught by creating a
   throwaway test user and confirming they could set their own
   `is_admin = true`.
2. The trigger written to fix #1 used `security definer`, which set
   `current_user` to the function's *owner* inside the trigger body — so its
   own role-allowlist check always passed and the protection never actually
   fired. Re-testing with the same throwaway user caught this too. Fixed by
   changing to `security invoker`.

Both are now live-verified working (`supabase/migrations/20260816000600...`
and `...700...`).

### 9.4 — Storage trimming
- Dropped `jobs.raw` (the full unprocessed source payload) — was pure
  storage bloat, nothing read it.
- Reduced `MAX_DESCRIPTION_CHARS` 12,000 → 8,000.
- Added `stripBoilerplate()` — regex-based removal of EEO statements,
  generic benefits blurbs, "click here to apply" filler, etc. Has a safety
  valve: if stripping would remove more than ~55% of the text, it's
  abandoned and the original is kept untouched (protects against
  false-positive matches nuking a real description). Verified via tests
  that safety-relevant phrases — security clearance requirements, travel
  percentage — always survive stripping.

### 9.5 — Scheduling + resilience (GitHub Actions)
- `.github/workflows/ingest.yml` — daily, 07:00 UTC.
- `.github/workflows/discover.yml` — weekly, Mondays 06:00 UTC, with a
  manual `limit_per_host` input for on-demand deeper crawls.
- Both also support `workflow_dispatch` (manual "Run workflow" button).
- **Fixed this cycle:** discovery originally let a single host's Common
  Crawl failure (504s are common — confirmed live, see §7) abort the
  *entire* run, discarding everything already found from other hosts. Now
  a failing host is logged and skipped; the run keeps what succeeded, and a
  later run picks up the skipped host. Covered by a new unit test.

---

## 10. Current live state (snapshot, 2026-08-17)

| Metric | Value |
|---|---|
| Jobs in the global pool | 1,768 (all currently `is_open`) |
| Global job sources | 100 (76 Greenhouse, 23 Ashby, 1 Lever) |
| Personal job sources | 0 (fully retired) |
| Companies discovered | 111 (111 allowed, 0 pending, 0 blocked) |
| Agency block list | 37 seeded entries |
| `job_matches` scored | 100 (capped per refresh call — see §5) |
| Decisions recorded | 0 (jobs table was truncated — see §11 — so decision history reset) |
| Registered users | 1 |
| Admins | 0 — **not yet bootstrapped, see §11** |

---

## 11. Known open items (as of this writing)

1. **Admin bootstrap not done.** `is_admin` is `false` for the only account.
   `/admin/review` is unreachable until this is flipped. Low urgency right
   now since there are 0 pending companies to review, but should happen
   before it's needed.
2. **Two credentials were exposed during this build cycle** and should be
   confirmed rotated: a GitHub PAT that was briefly visible in `.git/config`
   in plaintext, and the Supabase service-role key (pasted into chat once
   for troubleshooting). Neither should be treated as secret anymore.
3. **SmartRecruiters / Workable expansion, deliberately shelved.**
   Investigated live: Greenhouse/Lever/Ashby each return full job
   descriptions in one bulk API call, which is what makes them cheap to
   crawl. SmartRecruiters' list endpoint does **not** include descriptions —
   getting one requires a separate API call per job, which under the
   polite per-host throttle (§7) would make even a mid-size company take
   several minutes and risk starving the 30-minute Actions budget. Workable
   and Recruitee weren't confirmed live at all (no valid test subdomain
   found by guessing — would need to come from real discovery output, not
   guesswork). Decision: not worth it before demoing to classmates; revisit
   later if broader company coverage becomes a priority.
4. **Remotive/RemoteOK adapter code is dead but not deleted** (§9.2)  —
   harmless, but a future cleanup pass should remove
   `src/lib/ingestion/adapters/{remotive,remoteok}.ts` and their ~8
   dependent test/type references together, deliberately, rather than
   piecemeal.
5. **`jobs` table was truncated once**, deliberately, mid-cycle — 316
   mis-fingerprinted legacy rows (a side effect of the drift described in
   §9.1) were wiped, cascading to `job_matches` and the account's decision
   history (11 rows: 4 applied, 7 deny) at the time. This was confirmed live
   and explicitly approved before running. The pipeline has since refilled
   `jobs` correctly (1,768 rows, see §10), but the decision history is gone
   permanently — worth knowing if match-quality-over-time is ever discussed,
   since the learning layer's "memory" restarted from zero at that point.

---

## 12. Questions worth brainstorming from here

A few genuine forks, listed rather than answered, since they're judgment
calls not technical ones:

- **Coverage vs. speed tradeoff for new ATS platforms** (§11.3) — is broader
  company coverage worth building a slower, per-job-fetch ingestion path for
  platforms like SmartRecruiters, or does the app stay faster and leaner by
  sticking to platforms with bulk description APIs?
- **What does "ready for classmates" actually mean?** Feed populated, admin
  bootstrapped, secrets rotated gets it *functional*. Is there a UI/UX pass
  still wanted before other people see it, or is the priority to get real
  usage data first?
- **Multi-tenant readiness beyond the schema.** The data model has been
  multi-tenant-safe from day one (§3.1), but has that actually been
  exercised — e.g., does onboarding, resume upload, and scoring all work
  cleanly for a *second* concurrent account, or has it only ever really been
  tested with one?
- **How aggressive should the agency gate be?** Currently 0 companies are
  sitting in `pending` — either the discovered set has genuinely been clean
  so far, or the suspicion heuristics (`src/lib/ingestion/agency-gate.ts`)
  are tuned too loose. Worth a periodic gut-check once volume grows.
- **Discovery cadence** — weekly cron vs. more frequent manual runs (§7) —
  once the Lever gap and Common Crawl flakiness are less of a live concern,
  is weekly still the right default?
