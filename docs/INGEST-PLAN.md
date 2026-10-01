# Ingest plan: reach every board, close only what's gone

How the global job ingest (the GitHub Actions `Ingest jobs` workflow,
`worker/ingest.ts`) gets from "can't reach every board, and closes live jobs"
to full, safe coverage on GitHub's Free plan. Decided 2026-09-24 from a design
review: three independent designs, each attacked by a critic, then one
recommendation. This is that recommendation, kept as the build plan.

| PR | What | Status |
|---|---|---|
| 0 | Oldest boards first, stop cleanly inside a time budget | Merged |
| 1 | Database groundwork for the new closing rule, not switched on | Merged, migration applied |
| 2 | Switch the rule on: shadow mode, then for real | Merged; shadow until `INGEST_CLOSE_MODE=on` |
| 3 | Gone boards, error backoff, a red run when coverage slips | Merged, migration applied |
| 3b | A second scheduled run a day (17:17 UTC) while PR 4 is built | Built (`ingest-twice-daily`) |
| 4 | Several boards at once, with per-platform rates | Built (`ingest-concurrency`) |
| 5 | Fetch small and empty boards less often (only if PR 4 needs it) | To do |
| 6 | Remove the old rule after a week of green runs | To do |

## The problem (measured 2026-09-24)

- 8,575 active global boards (4,938 Greenhouse, 3,404 Ashby, 233 Lever),
  growing weekly through discovery.
- The workflow fetched boards one at a time, in whatever order the database
  returned them, and GitHub kills it at its time limit. 1,111 boards had never
  been fetched; 543 were 2 to 7 days behind.
- `reconcile_open_jobs_batch` closes any open job not seen for 5 days,
  whichever board it came from. A board the run didn't reach therefore had its
  live jobs closed.
- Speed isn't the problem. A sequential run that evening fetched 5,311 boards
  in 48.6 minutes (about 0.55 s each), with 81 errors and no rate-limit (429)
  replies. An earlier estimate of 6 to 12 s a board was wrong: the boards it
  counted were stamped across three separate hours, not one run.
- GitHub Free plan: 2,000 Actions minutes a month for the private repo.
  Discover takes up to 60 minutes a week (about 260 a month). Going over the
  quota stops every workflow until the month ends.

## The decision

Keep one daily GitHub job and change how jobs close. **A job closes only when
its own board was fetched successfully, all of that board's writes succeeded,
and the job was missing from the listing.** A board that wasn't reached, timed
out, or errored closes nothing. Jobs wrongly closed before this change reopen
when their board is next fetched, because `ingest_jobs` and `touch_jobs` set
`is_open = true`.

Not now: moving ingest to Supabase (pg_cron plus Edge Functions). It means a
Deno build of our code and two new database extensions (one in beta), and it
fails silently. It's the escape hatch at about 12,000 boards.

Rejected:
- Two runs a day: its worst case is 60 × 30 + 260 = 2,060 minutes a month, over
  the quota.
- Leases and row locking: the workflow's concurrency group already stops two
  GitHub runs overlapping.
- Inserting the newest 500 missing jobs every run: it quietly grows the index
  past the 500-per-board cap.
- Moving a board up a tier when its listing changes, and random spreading of
  due dates: not for v1.

## Safeguards folded in from the critiques

1. **Compare lists, with a guard on how much would close.** Pass the listed
   fingerprints (our company + title + location key for a posting), count what
   would close, and if that is over half the board's open jobs and at least
   10, hold off until a second fetch agrees. This catches a company rename or
   a change to our fingerprint code.
2. **The last board to list a job owns it.** Today the first board to insert a
   job owns it forever. `ingest_jobs` and `touch_jobs` set `company_id` to the
   board that listed it, so a job on two boards closes wrongly at most once.
3. **Only definite answers close a board's jobs.** Timeouts and server errors
   never do. Three 404s over at least 5 days means the board is gone; a 403 or
   unreadable response for 14 straight days counts too. Needs a typed fetch
   error and a `first_error_at` column.
4. **Error backoff lives in `next_due_at`,** so failing boards move back and
   never block the front of the queue.
5. **Slow start on database concurrency:** 2 to 3 lanes, rows sorted by
   fingerprint before writing so parallel writes can't deadlock, a longer fetch
   timeout for very large boards.
6. **A red run when coverage slips:** exit with an error when over 5% of boards
   have had no successful fetch in 72 hours, so GitHub's failure email means
   something.
7. **Workday keeps the time rule.** It only returns the newest 500 postings,
   so it can't show what disappeared. No Workday global sources exist today,
   but `worker/registry/promote.ts` can create them. See "Workday discovery"
   below for how boards get found.

## Build plan

### PR 0. Oldest boards first, stop cleanly (merged)

- `runner.ts`: `runIngestionForGlobalSources` loads every active global board
  ordered by `last_run_at` ascending, never-fetched first, then `id`, before
  processing any; takes a `deadline`, after which no new board starts; returns
  `{ results, notReached }`. `reconcileOpenJobs` takes a deadline too and stops
  between batches.
- `worker/ingest.ts`: boards stop starting at `INGEST_BUDGET_MIN` (default 21)
  minutes after the process starts; reconcile gets 1.5 minutes more. The
  summary logs the run time and how many boards were left for the next run.
  (The recommendation said 22; 21 leaves room for about a minute of checkout
  and `npm ci`, which count toward the workflow's timeout.)
- `ingest.yml`: schedule `17 5 * * *` (clear of Monday's discover at 06:00 and
  the Vercel scoring cron at 07:00, and off the hour), `timeout-minutes: 25`:
  at most about 760 minutes a month, about 1,020 with discover.
- Closing is unchanged.
- **Verify:** unit tests for the order and the deadlines (done), a live
  read-only check that the ordered query returns never-fetched boards first
  (done). After merging, run the workflow by hand and watch `last_run_at` ages
  for 3 days: the never-fetched count (1,111) should reach zero within 2 to 3
  runs, and at about 2,700 boards a run the full cycle is about 3 days, under
  the 5-day rule.

### PR 1. Database groundwork, not switched on (merged)

- Migration: `job_sources` columns `last_success_at`, `last_listed_count`
  (backfilled from "Fetched N" in `last_run_message`), `fail_streak`,
  `first_error_at`, `next_due_at`.
- A unique index on `companies(job_source_id)` (missing today).
- `close_board_unlisted(source, fingerprints[], dry_run)`, returning how many
  jobs would close and how many the guard held back.
- `reconcile_unowned_jobs_batch`: the 5-day rule, only for open jobs no active
  global board owns (about 237 today: usajobs, remoteok, remotive, some Lever,
  and a few Greenhouse and Ashby rows with no company).
- `ingest_jobs` and `touch_jobs`: the last board to list a job owns it.
- Regenerate `db.ts`.
- **Verify:** dry-run the close on real data and compare with what the 5-day
  rule would close; SQL checks.

Built as migration `20260924223411_board_scoped_closing` (applied 2026-09-24),
plus the types and the runner passing its board's company to `touch_jobs`.
One addition: `close_held_at` on `job_sources`, which is how the guard waits
for a second fetch (a hold older than 7 days doesn't count). The close takes
at most 500 rows a call and reports what remains, so no call nears the 8 s
statement timeout. Checked:
- In a rolled-back transaction on a real 20-job board: a full listing closes
  nothing, two missing close exactly two, an empty listing is held the first
  time and closes on the second (capped, with the rest reported), and both
  `touch_jobs` and `ingest_jobs` move ownership to the listing board.
- On 40 real boards (25 two to seven days behind, 15 fetched that day), with
  their live listings (26,314 postings) and the close in dry-run mode: no
  errors, no holds. The old 5-day rule would close 164 of their jobs, 58 of
  them (35%) still listed; the new rule would close 282 jobs no longer listed,
  and by construction nothing listed.
- Right now the old rule would close 4,253 jobs across the table; the narrowed
  rule, 0.
- Ownership changes are live from this migration: a feed listing now takes
  ownership of a job it lists. Nothing else changes until PR 2.

### PR 2. Switch the rule on (merged)

- `types.ts`: a `listsWholeBoard` flag on adapters and a `FetchError` carrying
  the HTTP status; the Greenhouse, Ashby and Lever adapters throw it.
- `runner.ts`: closing only for global, whole-board sources. The Vercel
  per-user path stays unchanged.
- `worker/ingest.ts`: call the narrowed reconcile.
- `src/app/api/cron/ingest/route.ts`: the Vercel cron also calls the old
  `reconcileOpenJobs`; switch it to the narrowed rule in the same PR, or it
  keeps closing the jobs of boards the GitHub run hasn't reached.
- `INGEST_CLOSE_MODE=shadow` logs what would close for 1 to 2 runs, then `on`.
- Vitest tests (no network) for the close decision, the guard, and "no close
  after a failed write".
- **Verify:** shadow counts against the old rule; jobs closed from lagging
  boards reopen on their next fetch.

Built as planned, plus bookkeeping: every board run now records
`last_success_at`, `last_listed_count` and its failure streak
(`fail_streak`, `first_error_at`), and a failed fetch keeps its HTTP status
(`FetchError`) for PR 3. A close that errors is logged and reported in the
board's run message but doesn't fail the board; its postings were written, and
the next run tries again. The Vercel cron switched to the narrowed rule
outright: in shadow mode the GitHub run still applies the old one, so nothing
stays open longer. `listsWholeBoard` is required on every adapter, so a new
source type has to say which kind it is.

**Switching it on.** The GitHub workflow reads the `INGEST_CLOSE_MODE`
repository variable (GitHub: Settings, Secrets and variables, Actions,
Variables), defaulting to `shadow`. After one or two shadow runs, read the
run's closing line ("by board (shadow) would close N across M boards", plus
any held boards), then set the variable to `on`. Setting it back to `shadow`
(or `off`) is the rollback; no deploy needed.

Checked on 6 live boards with the real runner in shadow mode: each fetched,
wrote its postings (up to 183 new per board under the 500 cap), recorded its
run and bookkeeping, and reported 0 to 7 jobs that closing would remove, with
no errors or holds.

### PR 3. Gone boards, backoff, and the health alarm (built)

- The 404 rule, the 14-day definite-error backstop, backoff through
  `next_due_at`.
- The summary log, and the red exit at over 5% unverified in 72 hours.
- Check by hand how Ashby and Lever answer for a board that no longer exists
  before enabling their gone rule. Today 133 boards return 404, holding 34
  open jobs: the first real test.

Built:
- **Failures are classified** (`classifyFailure`): 404 and 410 are "not
  found", 403 and an unreadable response (`UnreadableBoardError`, the
  adapters' "malformed response") are "refused", everything else (timeouts,
  5xx, 429, our own database errors) is transient and never counts.
  Checked by hand on 2026-09-24: Greenhouse, Ashby and Lever all answer a
  clean 404 for a board that doesn't exist.
- **Gone** (`isGone`): the current failure is "not found" and the board has
  failed 3 runs in a row over at least 5 days, or it's "refused" and has
  failed for 14 days. Its open jobs close through `close_board_gone`
  (migration `20260926000500`), which skips the mass-close hold, since the
  board has already been confirmed gone several times, and takes 500 rows a
  call. It follows `INGEST_CLOSE_MODE`: counted only in shadow, nothing in
  off. A gone board is rechecked in 7 days; if it comes back, its next
  successful fetch reopens its jobs. It stays active: switching gone boards
  off is still an open decision (below).
- **Backoff** (`next_due_at`): a first failure is retried on the next run,
  then 2, 4 and 7 days. Boards not yet due are skipped and counted
  ("backing off" in the summary). A success clears it.
- **The alarm**: after each run, `coverageHealth` counts healthy boards (not
  failing) with no successful fetch in 72 hours. Over 5%
  (`INGEST_ALARM_PCT`) and the run exits red, so GitHub's failure email
  means the ingest is falling behind. Failing boards are counted apart.
- The failure history starts where PR 1's backfill could see it (the last
  run before it), so boards that were already dead need about 5 more days to
  be declared gone.

Checked live with the real runner on three boards answering 404 (Greenhouse
and Ashby): each went to a streak of 2 and a 2-day wait, not gone (they had
failed for hours). Coverage right then: 1,111 of 8,575 unverified (13%), the
never-fetched boards PR 0's first run takes first, so the first runs may go
red until they're cleared.

### PR 4. Several boards at once (about 1 to 1.5 days)

- `worker/fetch.ts`: a per-host scheduler that reserves request slots safely
  (the current `PoliteFetcher` isn't safe under concurrency), with Retry-After
  handling, halving the rate on 429s, and a circuit breaker.
- A pool per platform, and a database semaphore with 3 lanes.
- Starting rates: Greenhouse 2 requests a second, Ashby 1.5, Lever 0.5.
  Raised toward 4, 3 and 1 only after a week with no 429s.
- Unit tests with a fake clock; fetch and database time percentiles logged
  each run.

**As built (2026-09-25).** The scheduler lives in
`src/lib/ingestion/pool.ts` rather than `worker/fetch.ts`, next to the runner
that uses it: `RateGate` (one per platform: it reserves slots before waiting,
halves its rate on a 429 down to an eighth, and trips after 5 in a row, which
stops that platform's pool for the run), `gatedFetch` (retries a 429 twice
within a 60-second Retry-After, and sends the ingest's User-Agent),
`Semaphore` (the 3 write lanes) and `runPool`. `runIngestionForGlobalSources`
uses them only when given `platforms`; the Vercel path is unchanged. Inserts
and touches are sorted by fingerprint so lanes writing at once can't deadlock.

- Rates rise through the `INGEST_RATES` repository variable, e.g.
  `greenhouse=4,ashby=3,lever=1`, with no deploy. Workers scale with the rate.
- Each run logs, per platform, boards, requests, 429s, and per-board fetch and
  write times with the average wait for a rate slot, plus the average wait for
  a write lane. High slot waits mean the rate is the limit (as intended); high
  lane waits mean the database is.
- A read-only probe of 60 real boards at the starting rates (no database
  writes) held each rate with no errors and no 429s.
- Expected at the starting rates: about 4,600 boards a 21-minute run instead
  of 2,200 (Lever finishes in about 8 minutes). With two runs a day, every
  Greenhouse and Ashby board is fetched about daily.

**First live run (manual, 2026-09-25 00:43 to 01:04 UTC).** 4,214 boards in
21 minutes (2,243 Greenhouse, 1,741 Ashby, 230 Lever), against about 2,200
before; every due board was fetched. Rates held at 1.8, 1.4 and 0.5 a second.
No 429s. 69 errors, almost all boards that answer 404. **8 boards (0.2%) hit
the database's 8-second statement timeout** while writing, against none in the
3,783 sequential fetches that evening: even 5-posting boards, on CPU rather
than waiting on a lock, clustered in time. The likely cause is the title
trigram index (`jobs_title_trgm_idx`, GIN, 34 MB) folding its pending list
into the index inside whichever insert fills it; three lanes fill it faster.

- Built (`ingest-write-retry`): a board's posting writes are retried once on a
  statement timeout. The close is never retried, since a second close call in
  one run would count as the confirming fetch for a held mass close. Timed-out
  boards were never lost, only deferred to the next run. The run logs how many
  boards needed the retry, and `INGEST_WRITE_LANES` can now be set from GitHub.
- Proposed, not applied (a live database change, needs an OK):
  `alter index public.jobs_title_trgm_idx set (fastupdate = off);` and the same
  for `jobs_dealbreaker_flags_idx`. Each insert then updates the index directly,
  a little slower on average but with no multi-second stalls. Reversible with
  `fastupdate = on`. Apply before raising the rates.

### PR 5. Fetch by board size (about half a day, only if needed)

Only if PR 4's logs show daily coverage doesn't fit. Boards with 51+ jobs
daily, 11 to 50 every 2 days, 1 to 10 every 3 days, empty boards weekly: about
3,600 fetches a day, about 2,175 of them Greenhouse, which is 18 minutes at 2
requests a second.

### PR 6. Cleanup (about an hour, after a week of green runs)

- Drop `reconcile_open_jobs_batch`; update `WORKER-SPEC.md`.
- Optional, measured separately: skip re-stamping `last_seen_at` on rows seen
  in the last 3 days, cutting about 130k index-heavy row rewrites a day.

## Workday discovery (planned 2026-10-01)

### Where it stands

Everything after "we know the board's address" is built: the adapter
(`adapters/workday.ts`), validation (`worker/registry/resolve.ts`), promotion
to a global source (`promote.ts`) and the capture queue (`board-queue.ts`).
What is missing is a supply of addresses. Measured 2026-10-01: 0 Workday
companies, 0 queued boards, 0 Workday sources, 0 Workday jobs, against 226,120
open jobs from Greenhouse, Ashby and Lever.

A board address is three parts, `tenant`, `wdN` and `site`
(`nvidia.wd5.myworkdayjobs.com/NVIDIAExternalCareerSite`). None can be guessed
from a company name, which is why name-based seeding skips Workday.

A paid API was considered and dropped (Parse, 1 credit per call, 20 jobs per
list call). It needs the board address as input, so it solves nothing we lack,
and it reads the same public pages our adapter reads for free.

### Where to get addresses, cheapest first

Tested live 2026-10-01 unless marked otherwise.

1. **Common Crawl index, free, already wired for Greenhouse and Ashby.**
   Workday does not block the crawler. A `matchType=domain` query for
   `myworkdayjobs.com` on `CC-MAIN-2026-39` returns 24 blocks; one block of
   3,000 URLs held 74 tenants. Rough estimate: 1,500 tenants per crawl, more
   across older crawls. The work is one `ATS_HOSTS`-style entry that matches by
   domain instead of by host, and `workdaySiteFromUrl` to read each URL.
2. **Wayback Machine index, free.** The same kind of query on
   `web.archive.org/cdx/search/cdx` with `collapse=urlkey`. The first 20,000
   rows for 2026 held 108 tenants and stopped at the letter D, so the full
   list is many times that. It also returns `impl-wdN` test sites, which the
   existing host pattern already rejects.
3. **`robots.txt` on each tenant, free.** A tenant's `robots.txt` lists a
   sitemap for every public careers site it has. So a single URL from sources
   1 or 2, even one that names no site, is enough to find all of that
   employer's boards. This turns one tenant into several boards (Workday
   tenants often run separate sites for campus, internal brands or regions).
4. **Extension captures, free, built.** A Workday posting a user saves queues
   its board. Slow, but it finds exactly the employers our users care about.
5. **Careers pages of companies we already know, free.** 4,169 companies are
   marked `unreachable` because they are not on Greenhouse, Lever or Ashby.
   Many are on Workday. Fetch each company's careers page and look for a
   `myworkdayjobs.com` link. Blocked today: none of those rows has a `domain`,
   so this needs the original list's domains re-imported first.
6. **Public lists, free.** Open-source job scrapers publish Workday tenant
   lists on GitHub. Not checked. Quality and licence vary; treat them as
   candidates to validate, never as facts.
7. **Search engine API, cheap.** `site:myworkdayjobs.com` plus an industry or
   city term. A few dollars per thousand queries. Only worth it if 1 to 3 come
   up short.

Not useful: certificate logs (Workday uses wildcard certificates, so tenants
don't appear; not checked live), guessing `tenant.wdN` from company names (a
wrong guess and a right one both answer 406 at the host root, so nothing
confirms the tenant without the site name).

### What has to change before a bulk import

The adapter is correct but too expensive for hundreds of boards.

- **One request per posting, every run.** A 500-job board costs 525 requests
  twice a day. At the fallback rate (0.5 a second, one worker) that is 17
  minutes for a single board, in a run that stops at 25. Fix: ask the database
  which postings it already has, read the detail page only for new ones, and
  `touch` the rest from the list. A 500-job board then costs 25 requests.
- **A rate for Workday.** It falls through to `FALLBACK_PLATFORM_RATE`. Each
  tenant has its own host name, but tenants share a `wdN` data center, so the
  gate should be per `wdN`, not one gate for all of Workday. The real limit is
  unknown and has to be measured.
- **The 2,000-result ceiling.** Workday's search stops at 2,000 results. The
  per-site `siteMap.xml` (it answers 200) may list every posting; if so it
  also lets Workday close by board instead of by time. Check before relying
  on it.
- **Agency gate.** Staffing firms use Workday too. Candidates go through
  `processCandidates` like every other source, so this is already covered.

### Build order

1. **Harvest, write nothing** (half a day). A worker script that pulls sources
   1 and 2, expands tenants through `robots.txt`, and prints distinct boards.
   The count decides how much of the rest is worth building.
2. **Detail only for new postings** (half a day to a day, with tests).
3. **Workday rate per data center** (a few hours), starting at 0.5 a second
   per `wdN`.
4. **Trial: 50 boards** through `board_candidates`, the path captures use.
   Watch 429s, run time and job counts for two days.
5. **Open it up** in steps (500, then all), with the weekly `discover` run
   picking up new tenants.
6. **Later:** sitemap listing past 2,000, closing by board, source 5.

### Not verified

How Workday rate limits (per tenant, per data center or per IP); how many
harvested boards are live and hiring; whether the sitemap lists every posting;
how many Workday postings duplicate jobs we already have from another board.

## Open decisions for the owners

1. **Now:** should manual local ingest runs be allowed? The 5,311-board run on
   the evening of 2026-09-24 ran 48.6 minutes, so it wasn't a GitHub run
   (those stop at 30) and ran outside the setting that stops two ingest runs
   overlapping.
2. **Before PR 3:** should boards confirmed gone be switched off automatically?
3. **Decided 2026-09-25:** PR 4 starts at 2, 1.5 and 0.5 requests a second
   and rises to 4, 3 and 1 after a week with no 429s. The first manual run
   after PR 3 fetched about 2,200 boards in 21 minutes (a quarter of them),
   so each board was refreshed only every 4 days or so.
4. **Only with PR 5:** new postings on small boards could show up 2 to 3 days
   late.
5. **Optional:** should the feed hide jobs whose board hasn't been confirmed for
   7 or more days? This affects what users see; it closes nothing.
6. **At about 12,000 boards:** higher rates, a paid GitHub plan or a public
   repo, or moving to Supabase.

## What was verified, and what wasn't

Checked with read-only SQL during the review: the 5,311-board run (48.6
minutes, 5,230 ok, 81 errors, no 429s or timeouts); never-fetched boards (538
Greenhouse, 573 Ashby); no index on `companies.job_source_id`; 15 indexes on
`jobs`; 3 boards failing on a statement timeout; 137 boards failing, 133 of
them with 404s holding 34 open jobs; pg_cron and pg_net not installed.

Not verified: the job boards' real rate limits; how Ashby and Lever answer for
a board that no longer exists; how many jobs are listed on more than one board
(the critics measured 70, 2,490 and 2,897 by different methods); what this
morning's scheduled run did (GitHub's run logs weren't visible); Supabase Edge
CPU and memory figures.
