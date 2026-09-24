# Job Acquisition Worker — Spec

A standalone job-ingestion system that runs outside Vercel, owns company discovery
and source management, and fills the global `jobs` table. Developed and testable
independently of the webapp; drops in with no webapp refactor because **the
database is the interface**.

---

## 1. Why this is separate

The webapp is a read-mostly product: authenticate, score, feed, learn. Job
acquisition is a crawler: hundreds of HTTP calls, minutes of runtime, per-domain
rate limits, and a company registry that changes constantly. Those two things have
different runtimes, different failure modes, and different deploy cadences.

Concretely, Vercel can't host it: `maxDuration = 60` and Hobby cron frequency
limits cap you at ~250 jobs. Target is 8,000–12,000.

**Development safety matters too.** During the beta the webapp must keep working
while the worker is actively being built. A separate execution path means a broken
worker never breaks a deploy, and agents can iterate on it without touching
webapp code.

---

## 2. The seam

```
┌──────────────────┐                          ┌──────────────────┐
│  WORKER          │                          │  WEBAPP          │
│  (GitHub Actions)│                          │  (Vercel)        │
│                  │   writes                 │                  │
│  companies       │──────► jobs ◄────────────│  reads           │
│  resolver        │        job_sources       │  scores          │
│  adapters        │◄────── company_requests ─│  writes requests │
│  runner          │                          │                  │
└──────────────────┘                          └──────────────────┘
         service-role key                        user session / RLS
```

**The worker writes exactly two tables: `jobs` and `job_sources` (status fields).**
It never touches `job_matches`, `decisions`, `scoring_weights`, `profiles`, or
`resumes`. This is not a convention to remember — `runner.ts` already works this
way, and its own docstring says *"Scoring is intentionally out of scope here;
that's owned by src/lib/matching."*

**The webapp keeps ownership of scoring.** New jobs land unscored; the webapp
scores them. This preserves the `CLAUDE.md` rule that `src/lib/matching/` isn't
modified, and it means the worker never needs to know a user exists.

### The one shared piece: `normalize.ts` / `fingerprint()`

Dedupe correctness depends on both sides computing the same fingerprint. This
must **never** be duplicated or reimplemented — if it drifts, `jobs` fills with
near-duplicate rows and the `onConflict: 'fingerprint'` upsert silently stops
protecting you. The worker imports it from `src/lib/ingestion/normalize.ts`.

---

## 3. Layout

Same repo, separate execution path. Not a separate repository.

```
worker/
  cli.ts              entry point — `npm run ingest`
  registry/
    companies.ts      company list management
    resolve.ts        company name -> {ats_platform, slug}
  schedule.ts         batching, per-domain rate limiting, ordering
  fetch.ts            polite fetch: throttle, jitter, User-Agent, retries
src/lib/ingestion/    UNCHANGED — adapters, normalize, registry, runner
.github/workflows/
  ingest.yml          scheduled run
```

**Why same repo, not a separate one:** the worker reuses the seven working
adapters and `normalize.ts` verbatim. A separate repo means either publishing a
shared package or copy-pasting the fingerprint logic — the one thing that must
not drift. You also currently have **zero commits**; don't start by managing two
repos.

It stays genuinely standalone in the ways that matter: own entry point, own
deploy target, own schedule, never imported by the Next app. Add `worker/` to
`.vercelignore`. Split it into its own repo later if you want — the DB contract
means nothing breaks when you do.

**Scoping for agents:** "work only in `worker/`, treat `src/` as read-only" is a
clean, enforceable instruction.

---

## 4. Schema changes

### 4a. Global sources — do this first

`job_sources.user_id` is `NOT NULL` today. At 300 companies × 30 users that's
9,000 rows and 30 redundant fetches of every company board.

```sql
alter table job_sources alter column user_id drop not null;
-- NULL user_id = system-owned global source
```

RLS: authenticated users may `select` global sources; only service-role may
write them. Per-user sources keep existing policies.

Then add a runner sibling — a near-copy of `runIngestionForUser` swapping
`.eq('user_id', userId)` for `.is('user_id', null)`:

```ts
export async function runIngestionForGlobalSources(
  supabase: SupabaseClient<Database>,
  opts?: { limitPerSource?: number },
): Promise<IngestSourceResult[]>
```

**Do this migration before seeding, not after.** It's trivial now and painful
once 300 rows exist.

### 4b. `companies` — the resolution registry

| column | type | notes |
|---|---|---|
| `id` | uuid pk | |
| `name` | text | display name |
| `domain` | text nullable | disambiguates duplicates |
| `ats_platform` | enum nullable | greenhouse / lever / ashby / smartrecruiters / workable / workday / none |
| `ats_slug` | text nullable | board token |
| `resolution_status` | enum | `pending` / `resolved` / `unreachable` |
| `job_source_id` | uuid nullable | FK once a source row is created |
| `priority` | int | user-requested outranks seed |
| `last_checked_at` | timestamptz | |
| `created_at` | timestamptz | |

Resolution must be **idempotent and rerunnable** — firms migrate ATS platforms,
so today's `unreachable` is next quarter's hit. Re-check `unreachable` rows
monthly, never delete them.

### 4c. `company_requests` — user-submitted

| column | type |
|---|---|
| `id` | uuid pk |
| `user_id` | uuid FK auth.users |
| `raw_input` | text |
| `company_id` | uuid nullable, set on resolve |
| `status` | `pending` / `resolved` / `unreachable` |
| `created_at` | timestamptz |

RLS: users insert and read their own. Worker reads all via service role.

This is the highest-value feedback instrument in the beta — what classmates type
tells you exactly where coverage is thin, more concretely than any survey.

---

## 5. Components

### Resolver
Takes `companies` rows with `resolution_status = 'pending'`, probes each ATS
endpoint in order, writes back platform + slug, creates a global `job_sources`
row on a hit.

| Platform | Probe |
|---|---|
| Greenhouse | `GET boards-api.greenhouse.io/v1/boards/{slug}` |
| Lever | `GET api.lever.co/v0/postings/{slug}?mode=json` |
| Ashby | `GET api.ashbyhq.com/posting-api/job-board/{slug}` |
| SmartRecruiters | `GET api.smartrecruiters.com/v1/companies/{slug}/postings` |
| Workable | `GET workable.com/api/accounts/{slug}?details=true` |

Slug candidates from the company name: lowercase, strip punctuation/spaces, strip
`inc|llc|corp|the`. Expect **40–50% resolution** across a broad list — MBB,
Amazon, and most bespoke portals will miss, and that's fine.

### Polite fetch (`worker/fetch.ts`)
Adapters already accept an injected `fetch` via `ctx.fetch`, so throttling drops
in with **no adapter changes**. Requirements: per-domain rate budget (not global),
5–10s between same-domain requests with jitter, descriptive `User-Agent` with
contact info, honor `robots.txt` and `Crawl-delay`, exponential backoff on 429/5xx,
hard cap on retries.

### Scheduler
Not everything every run. Order by `priority`, then staleness. Cap per-run
duration. A run should be interruptible and resumable — GitHub Actions can be
cancelled mid-run and the next one should pick up cleanly.

### Limits
Raise `DEFAULT_LIMIT_PER_SOURCE` from 50 for company boards — most have well
under 200 open roles and there's no reason to truncate. Keep a cap for aggregator
sources (Muse, RemoteOK), which are effectively unbounded. (Done 2026-09-24: 500
for every source; the aggregators list far fewer than that.)

---

## 6. Running it

**Host: GitHub Actions.** Free at 2,000 min/month on private repos (a daily
15-minute run is ~450), 6-hour ceiling you'll never approach, and it runs whether
or not your laptop is open — which matters once classes start Aug 25.

```yaml
# .github/workflows/ingest.yml
on:
  schedule: [{ cron: '0 7 * * *' }]
  workflow_dispatch:          # manual trigger — keep this
```

Secrets: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `ANTHROPIC_API_KEY`.

Because the entry point is a plain script, the same command runs from Actions,
your laptop, or a future Fly box. **The host is a swappable detail** — if Actions
annoys you in week two, moving is a ten-minute change.

### Local development safety

```bash
npm run ingest -- --dry-run              # print, don't write
npm run ingest -- --source greenhouse:stripe
npm run resolve -- --limit 25 --dry-run
```

`--dry-run` is not optional polish. You'll be developing this against a live
database during an active beta; you need to see what a run *would* insert without
inserting it.

For destructive schema work, use a **Supabase branch** rather than the live
project.

---

## 7. Webapp integration checklist

Deliberately small — most of it is deletion.

- [ ] Add "Request a company" input → `company_requests` (one field, one action)
- [ ] Settings → Sources: show global sources read-only, alongside personal ones
- [ ] Scoring pass for newly-ingested jobs (heuristic for all; LLM only top ~40/user/day)
- [ ] `/api/cron/ingest` becomes redundant — keep as a manual trigger or delete
- [ ] Remove the `vercel.json` ingest cron once Actions is verified
- [ ] `.vercelignore` += `worker/`

**No changes required to:** `src/lib/matching/`, `src/lib/ingestion/adapters/`,
`normalize.ts`, feed, onboarding, auth.

---

## 8. Build order

1. `job_sources.user_id` nullable + `runIngestionForGlobalSources` — **blocks everything**
2. `worker/cli.ts` + `fetch.ts`, running existing adapters against global sources
3. GitHub Actions workflow; verify a real run end to end
4. `companies` table + resolver; seed 500–600 and run it
5. Raise per-source limits; verify job count and business-role share
6. `company_requests` + the webapp input field
7. Monthly re-resolution of `unreachable`

Steps 1–3 are the unlock: after them you can add companies without touching code.
Step 4 is where volume actually arrives.

---

## 9. Deferred: the generic scraper

A `generic_scrape` adapter — fetch an arbitrary career-page URL, hand the text to
Claude with a JSON schema, get jobs back — was considered and **deliberately
deferred**. Not cancelled; gated.

**Why it's not in scope for Aug 25:** its target set is whatever the resolver
*fails* to resolve, which isn't known until the resolver runs. Volume targets are
met without it. The Workday adapter already covers the highest-value segment that
lacks public JSON (Big 4, banks, CPG, health systems). What remains is mostly
bespoke enterprise portals — MBB, Amazon — which are the hardest targets, usually
sit behind Cloudflare/DataDome-class anti-bot, and carry permanent maintenance cost.

**Decision gate — revisit at the Aug 13 checkpoint, only if all three hold:**

1. Total jobs is materially short of 8,000 after the resolver runs
2. `company_requests` shows repeated demand for specific unresolved companies (this is the real signal — 8 people asking for the same firm beats any guess)
3. Phases 0–1 are otherwise done, with slack before Aug 20

**Shape if built:** one adapter, not one per company. Config is `{url}`. Rows in
`job_sources` per company, same as every other source — no new code per site. Use
LLM extraction rather than CSS/XPath selectors: selectors break every 1–4 months
per site and fail silently. Detect JS-rendered shells (suspiciously short text)
and fall back to a headless render only for those. Cap at 3–5 companies. If a
target sits behind serious anti-bot, drop the company rather than escalate.

Adding this later is purely additive — `job_source_type` is an enum, adapters
self-register in `registry.ts`, and `CLAUDE.md` documents source-type addition as
a 3-step change. Nothing here needs to be designed for in advance.

---

## 10. Definition of done

| Metric | Target |
|---|---|
| Total jobs in `jobs` | 8,000–12,000 |
| Business-function share | ≥40% |
| New jobs/day | 150–300 |
| Companies resolved | 200–300 of 500–600 attempted |
| Worker run duration | < 20 min |
| Webapp code changed | ≤ 6 files |
