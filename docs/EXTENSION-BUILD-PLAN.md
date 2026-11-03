# Weavio browser extension — phased build plan

The extension is a **new client-side ingestion and application surface** for
Weavio. It does at the point of the job what the app does after it: capture the
role you are looking at, tailor a résumé to it, record it to your tracker, and
help you fill the application — without leaving the job site.

The spine is always the same and reuses the webapp:

```
job page  →  extension (content script + popup)  →  Weavio API route  →  existing pipeline
                                                     (normalize · dedup · score · tailor)
```

The extension never contains business logic that matters for money or truth.
Entitlements, résumé grounding, scoring, and dedup all run **server-side** in the
webapp; the extension is a thin, replaceable client.

Build it the way the coach was built: **one branch and one PR per step**, each
step verified before the next. Steps are grouped into phases; ship phase by
phase.

---

## Repository layout

- The **extension** lives in an `extension/` subfolder of the JobMatch repo (not
  built or served by Next). A subfolder over a separate repo so it shares
  `src/lib/types.ts` and the domain types, and so an API contract change and its
  client move in one commit. Its own `package.json` and bundler (esbuild or Vite)
  produce the loadable extension; nothing in `extension/` is imported by the app.
- The **API routes** the extension calls live in the webapp under
  `src/app/api/ext/*` — the same shape as `src/app/api/cron/ingest/route.ts`
  (a route that authenticates by header and uses the service-role client for any
  `jobs` write).

## Read first (before writing any step)

`CLAUDE.md`, and these existing pieces the plan reuses. The exact symbols are
named below (verified against the current code); still read them, because the
friend's résumé domain moves independently:

- `src/lib/ingestion/normalize.ts` — `fingerprint(job)` (SHA-256 of canonical
  company | title | coarsened location) is the dedup key; capture must reuse it.
- `src/lib/ingestion/runner.ts` — `upsertJobs(supabase, ingested, companyId)` →
  the `ingest_jobs` RPC. This is the only sanctioned path into `jobs`.
- `src/lib/matching/score.ts` — `loadMatchProfile`, `loadScoringState`,
  `computeMatch(job, profile, state)` (pure), and `scoreNewJobsForUser(supabase,
  userId, opts)`.
- `src/app/api/cron/ingest/route.ts` — the header-authenticated route + service
  client pattern to copy.
- `src/app/studio/resume/actions.ts` — `tailorResume(jobId, mode)` returning
  `TailorResult { content: TailorContent; documentId }`. **It resolves the user
  from the session**, so it needs the Step 2.2 refactor. Do not fork it.
- `src/app/studio/resume/TailorClient.tsx` — the client-only `downloadDocx` OOXML
  builder to lift into a shared server-capable renderer (Step 2.3).
- `src/lib/entitlements/limits.ts` — `ENTITLEMENTS`, `ACTIVE_PLAN` (hardcoded
  `'beta'`), `limitFor`. The Pro tier is a new plan key, never a rewrite.
- `src/lib/matching/llmBudget.ts` — `claimLlmCalls`, the per-user daily spend
  backstop the capture and tailor calls must claim against.
- The `jobs` (global, service-role only), `job_matches` (per-user), and
  `applications` (tracker) tables.

---

## Cross-cutting decisions (settle these once, they touch every phase)

### Auth — a scoped extension token
The extension acts as the signed-in user. Use a **bearer token**, not the session
cookie:
- A "Connect browser extension" section in Settings mints a long-lived,
  **revocable** token. Store only a hash server-side in a new `extension_tokens`
  table (`user_id`, `token_hash`, `label`, `created_at`, `last_used_at`,
  `revoked_at`). The user pastes the token into the extension once; it lives in
  `chrome.storage`.
- Every API route validates `Authorization: Bearer <token>` → resolves `user_id`.
- `host_permissions` for the Weavio domain means the extension's fetches are not
  subject to page CORS, so no CORS config is needed on the server.

Rejected: riding the Supabase session cookie. It only works while a web session
is live and depends on SameSite behavior that is fragile to get right.

### Entitlements — server-enforced, always
The extension may **hide** a Pro button, but the server re-checks the plan on
every gated call. A hidden button is not a lock. Pro/lifetime is a new plan in
`limits.ts`; the tailor endpoint claims the relevant entitlement (`tailored_pairs`
or a new key) and returns 402-style `{ ok: false, error: 'upgrade' }` for
free-tier users.

### Security and privacy (non-negotiable)
- **Never auto-submit an application.** The extension fills fields; the user
  reviews and submits. This mirrors the app's action-boundary posture.
- **Never touch credential or payment fields**, and never store them.
- **Minimal host permissions.** Scope `host_permissions` to known job domains and
  the Weavio domain, never `<all_urls>`. `activeTab` for the capture button.
- **Truthful résumés.** The tailor must keep the app's fact-guard discipline — a
  JD-tailored résumé is reworded and reprioritized, never fabricated. No
  employer, title, metric, or date the user does not already have.
- A published **privacy policy** is required (the extension reads page content);
  Phase 4.

### Per-site brittleness — the real maintenance cost
Reading a JD, injecting UI, and filling forms all depend on other sites' DOMs,
which change without notice. Strategy: a **generic path** that works everywhere
imperfectly, plus **known-ATS overrides** (Greenhouse, Lever, Ashby, Workday,
LinkedIn) for the handful of sites that carry most traffic. Always keep a
manual fallback so nothing is a dead end when a selector breaks.

---

## Coverage: every career page is the goal

The target is that the extension works on any career page: it reads the job,
puts the tailored résumé into the upload, and fills the application. That is
reachable because a handful of applicant tracking systems (ATSes) run most career
pages, including ones on the employer's own domain (`careers.acme.com` is often
Workday, iCIMS or Greenhouse underneath). So coverage is built in two layers,
the same way job sources are:

1. **A generic path that works anywhere, imperfectly.** Reading: JSON-LD, then
   page text, then a guarded LLM pass (Step 1.3). Résumé: the drag chip (Step
   2.4), which works on every uploader because the page sees a real user drop.
   Autofill: label matching against the user's application profile (Phase 3).
2. **A dedicated handler per major ATS**, one file each, selected by URL or page
   markers. No ATS-specific branching outside those files, same rule as
   `src/lib/ingestion/adapters/`. When a handler breaks, the generic path still
   runs, so nothing is a dead end.

### Status by ATS

| ATS | Read the job | Résumé into upload | Autofill | Notes |
|---|---|---|---|---|
| Lever | ✅ JSON-LD, tested | ✅ Attach, tested (2.6) | ✅ generic, tested (3.2) | Location is a search box; the filler picks the suggestion |
| Ashby | ✅ JSON-LD, tested | ✅ Attach, tested (2.6) | ✅ generic, tested (3.2) | Also has an autofill uploader and a cover-letter field; Attach skips both |
| Greenhouse | ✅ board API (1.3b), tested | ✅ Attach, tested (2.6) | ✅ generic, tested (3.2) | New `job-boards` pages have no JSON-LD; the resolver reads the API instead |
| USAJOBS | ✅ JSON-LD, tested | n/a | n/a | Applications happen on login.gov-gated USAJOBS; out of scope |
| Workday | ✅ per-job API (1.3b), tested; imported as a source (1.8) | ✅ Attach into Autofill with Resume (mock-tested) | ✅ list-button dropdowns (mock-tested) | Behind a per-employer sign-in; needs a live check after signing in |
| iCIMS, SmartRecruiters, Oracle/Taleo, SuccessFactors | untested | untested | untested | Test before Phase 3 |
| LinkedIn, Indeed | untested | n/a (Easy Apply) | out of scope v1 | Search pages need the selected job, not the page |

### Workday findings (tested live 2026-09-23)

Tested on NVIDIA, Salesforce, Target and Adobe tenants.

- **Full job pages (`/job/...`) carry JSON-LD**, server-rendered, so the reader
  works there.
- **The split view does not.** On a desktop-width window, clicking a job in
  search results opens it beside the list and changes the URL to
  `/details/<id>` with no reload. That page has no JSON-LD, its title is "Search
  for Jobs", and its `<h1>` and `og:title` are the site name ("CAREERS AT
  NVIDIA"). The generic reader would save a job titled "CAREERS AT NVIDIA" with
  the whole result list in its description. This is how most people browse
  Workday, so it has to be handled.
- **Workday has a public per-job JSON endpoint** keyed by the URL:
  `https://<tenant>.<wdN>.myworkdayjobs.com/wday/cxs/<tenant>/<site>/job/<jobPostingId>`
  returns title, full HTML description, primary and additional locations,
  requisition id, time type and remote type. It resolves both `/job/` and
  `/details/` URLs and works from a server (HTTP 200 without cookies).
- **Employer names are legal entities with codes:** "2100 NVIDIA USA",
  "100 Salesforce, Inc.", "1114 Target Enterprise Inc", "ADUS-Adobe Inc.". The
  tenant subdomain (`nvidia`, `salesforce`, `target`, `adobe`) appears as a word
  in each, so the brand is the matching word(s) in their original casing, with
  the cleaned legal name as the fallback when the tenant doesn't match.
- **Locations are free text in each employer's own style:** "US, CA, Santa
  Clara", "Texas - Austin Metro - Remote", a full street address, or just "San
  Francisco". Keep the text as written; take extra locations from the JSON
  endpoint ("San Francisco + 1 more"). The JSON-LD path also appends "United
  States of America", which the US-suffix trim doesn't recognize yet.
- **Applying:** "Apply" opens *Start Your Application* with **Autofill with
  Resume**, **Apply Manually** and **Use My Last Application**. The JSON says
  `includeResumeParsing: true`. So on Workday, getting the tailored résumé into
  *Autofill with Resume* makes Workday fill most of the form itself. After
  that comes a per-employer Workday account: the user signs in or creates it
  themselves; the extension never does.

### Step 1.3b: known-ATS resolvers ✅
**Built.** `src/lib/ingestion/capture-resolvers/`: a resolver is
`{ name; requestFor(url): string | null; parse(body, url): PageJob | null }`,
registered in `RESOLVERS`. `captureJob` tries `resolveKnownAts` first
(`extraction: 'ats'`, no LLM claim) and falls back to `interpretPage(raw)` on no
match or any failure.
- **Workday** (`*.wdN.myworkdayjobs.com`): `/job/<loc>/<id>`, `/details/<id>`,
  locale prefixes and `/apply` all resolve through the per-job endpoint. The
  saved URL is Workday's `externalUrl` (the `/job/` form), so a split-view and a
  full-page capture of one job share a URL. Employer via `workdayEmployer`
  (brand from the tenant); extra locations as "A + N more"; `remoteType`
  containing "remote" marks the location Remote.
- **Greenhouse** (`job-boards.` / `boards.greenhouse.io`, plus the
  `embed/job_app?for=&token=` form) through the board API, mapped exactly as the
  feed adapter maps it, and the saved URL is `absolute_url`: a capture comes out
  identical to the ingested row.
- Also fixed: the JSON-LD location trim now drops "United States of America".
**Safety.** Requests are fixed templates on allow-listed hosts; path segments
that could escape the template (slashes, dot-segments, or their percent
encodings) are refused; one request, 6 s timeout, `redirect: 'error'`.
**Verified live** on split-view URLs from NVIDIA, Salesforce, Target and Adobe
given a junk page reading (so only the API could get them right): correct
title, brand, location and `/job/` URL for all four; the Greenhouse capture
matched the ingested row field for field.
**Not covered yet:** Workday sites on `myworkdaysite.com`; Greenhouse boards
embedded on an employer's own domain (`?gh_jid=`, board unknown); both fall
back to the page.

### Permissions this implies
- **Default stays `activeTab`**: the extension touches a page only when the user
  clicks it, works on any site, and installs without the "read and change all
  your data on all websites" warning.
- **Embedded boards** (a Workday or Greenhouse frame inside `careers.acme.com`)
  can't be read with `activeTab` alone, which covers only the top frame's
  origin. The fix is `optional_host_permissions` for the major ATS domains,
  requested at runtime when the user turns on on-page features, plus
  `allFrames` injection. The same grant enables the on-page drag chip and
  autofill button on those domains.

### Phase 3 shape (autofill), informed by the above
- Form handlers live in `extension/src/ats/<ats>.ts` with a generic label
  matcher as the fallback, mirroring the ingestion adapter registry.
- **Workday handler first**: multi-step wizard; stable `data-automation-id`
  attributes shared across tenants (one handler covers every Workday employer);
  custom dropdowns that need click-to-select, not `<select>` values; React
  inputs that need the native value setter plus an `input` event. Lead with
  the *Autofill with Resume* path.
- Then Greenhouse and Lever (plain forms; mostly generic), then iCIMS.
- Never: creating or signing into ATS accounts, CAPTCHAs, or clicking submit.

---

## Phase 0 — Foundations

### Step 0.1 — Extension token issuance and validation
**Goal.** The user can connect the extension to their account; the server can
turn a token into a user.
**Files.** migration `extension_tokens`; `src/app/settings/extension/` (a
"Connect extension" page that mints/lists/revokes tokens); `src/lib/ext/auth.ts`
(`resolveExtToken(token) -> userId | null`, constant-time hash compare).
**Acceptance.** A minted token validates to the right user; a revoked token
fails; the token is shown once and only its hash is stored.

### Step 0.2 — Extension scaffold
**Goal.** A loadable MV3 extension with a popup and a place to store the token.
**Files.** `extension/manifest.json`, `extension/popup.{html,ts}`,
`extension/lib/api.ts` (typed fetch to the Weavio API with the bearer token),
build config.
**Manifest v1:** `permissions: ["activeTab", "scripting", "storage"]`,
`host_permissions: ["https://<weave-domain>/*"]`.
**Acceptance.** Load unpacked in Chrome; the popup opens, accepts a token, stores
it in `chrome.storage`, and a "test" call to a `GET /api/ext/me` route returns
the user's email.

---

## Phase 1 — Capture a job (feed + tracker)

The pipeline reuses `src/lib/ingestion/` end to end — the capture route builds
the same `IngestedJob` shape an adapter produces and pushes it through the exact
dedup/insert path, so a captured job merges cleanly with the same job if
ingestion already has it.

### Step 1.1 — Read the job off the page ✅
**Built.** `extension/src/collect.ts` is injected on click (`activeTab` +
`scripting`) and gathers only raw material — URL, titles, og tags, `<h1>`, every
JSON-LD block, main text — as a `RawPage`. The shared, pure
`src/lib/ext/page-job.ts` `interpretPage` turns that into a `PageJob`, preferring
schema.org **`JobPosting` JSON-LD** (which most boards embed for Google Jobs)
and falling back to page text (employer from the tab title, navigation and apply
form trimmed). The popup previews title, employer · location, and an excerpt.
**Tested on live postings:** Lever, Ashby, and USAJOBS embed JSON-LD (clean
fields); Greenhouse's new `job-boards` pages do not (page-text path, employer from
the tab title). USAJOBS' JSON-LD description is only a summary, so a thin
structured description yields to the fuller page text.

**Carry into 1.3–1.4:** the extension sends the **`RawPage`**, not its own
interpretation, and the server re-runs `interpretPage` — so extraction improves by
deploying Weavio, not by shipping an extension update through store review.

### Step 1.2 — Add an `extension` job source (migration) ✅
**Built.** Migration `20260924015606_extension_job_source` adds `'extension'` to
the `job_source_type` enum. That enum is both a job's **origin**
(`jobs.source_type`) and a runnable feed's **type** (`job_sources.type`), and
there is no extension feed, so a check constraint (`job_sources_type_is_a_feed`)
keeps `'extension'` out of `job_sources`. In code, `JOB_SOURCE_TYPES` stays the
runnable feeds (registry, Settings); new `JOB_ORIGINS` = feeds + `'extension'`
types `IngestedJob` and `FeedItem`; `isJobSourceType` narrows DB values before
the runner looks up an adapter. `ingest_jobs` reads the enum, so it accepts
extension jobs unchanged. `source_name` will carry the page host.
**Verified live.** A `jobs` row writes with `source_type 'extension'` (in a
rolled-back transaction); a `job_sources` row with type `'extension'` is rejected.

### Step 1.3 — Page → IngestedJob adapter ✅
**Built.** `src/lib/ingestion/capture.ts` (beside the adapters, not in
`adapters/`: it isn't a `JobSourceAdapter`, since there is no feed to fetch).
- `rawPageSchema` validates the extension's payload with the server's own caps.
- `captureJob(raw, claimLlm)` runs `interpretPage`. JSON-LD pages are used as is
  and **never call `claimLlm`**, so they don't touch the budget. The page-text
  path calls `claimLlm()` and, only if granted, asks Claude (guarded
  `structured()`, Haiku) for title, employer, location and `is_job_posting`,
  falling back to the `interpretPage` reading.
- `pageToIngestedJob` normalizes exactly like the feed adapters (`normalizeText`,
  `stripBoilerplate`, `truncateDescription`, salary from the text, remote mode):
  `source_type 'extension'`, `source_name` = host, `url` and `external_id` =
  `canonicalJobUrl` (tracking params, fragment, trailing slash, default port
  dropped; job-identifying params like `gh_jid` kept).
- Employer fallback `companyFromUrl` (`jobs.lever.co/acme`, `acme.wd5.myworkdayjobs.com`,
  `careers.acme.com` all → Acme; null on multi-employer boards). A board's own
  name (og:site_name "USAJOBS", "LinkedIn") is never accepted as the employer.
- Returns `looksLikeJob` (the LLM's verdict when it ran) instead of rejecting,
  so the popup can ask "Save anyway?"; hard failures are `bad_url`, `no_title`,
  `no_company`.
**Checked live** on current Greenhouse, Lever, Ashby and USAJOBS postings from
the index.

**Carry into 1.4:** stored URLs aren't canonical (USAJOBS rows are
`https://www.usajobs.gov:443/job/…`), so the URL lookup must match on the
canonical form of both sides, not `url = <captured url>`. Fingerprints won't
line up either: Ashby's JSON-LD says "Halter", "Brisbane, Australia" where the
ingested row says "halter", "Brisbane".

### Step 1.4 — The capture endpoint (feed) ✅
**Goal.** Turn the `IngestedJob` into a scored job the feed shows.
**Files.** `src/app/api/ext/capture/route.ts` (header-auth + service client, like
`api/cron/ingest/route.ts`).
**Pipeline (all reuse, exact calls):**
1. validate bearer token → `userId`; `claimLlmCalls(service, userId, 1, cap)`;
2. **look the URL up first:** `select id from jobs where url = <normalized url>`
   (or the board's external id). If the job is already in the index — ingested
   from Greenhouse, Lever, USAJOBS, etc. — reuse it and skip to step 5. The
   fingerprint alone is not enough: found live, USAJOBS' JSON-LD names a
   sub-office ("SBSE CAMP COLL") where the ingested row says "Internal Revenue
   Service", so a fingerprint-only path would insert a **duplicate** of a job
   Weavio already has;
3. build the `IngestedJob` (1.3), then `upsertJobs(service, [job], null)` — this
   fingerprints via
   `fingerprint()` (SHA-256 of canonical **company | title | coarsened
   location**), applies `dealbreakerFlags()` + `extractJobFacts()`, and calls the
   `ingest_jobs` RPC, which is dedup-safe (an existing fingerprint refreshes only
   `last_seen_at`/`is_open`);
4. the RPC returns only the **count of new rows, not the id** — so
   `select id, fingerprint from jobs where fingerprint = <fp>` to get `jobId`
   (and `alreadyExisted = newCount === 0`);
5. score just this job: `loadMatchProfile(service, userId)` +
   `loadScoringState(service, userId)` + `computeMatch(jobRow, profile, state)`,
   then `job_matches.upsert({ user_id, job_id, score, reasoning, signals,
   scored_by, model }, { onConflict: 'user_id,job_id' })`. (Prefer this targeted
   single-job score over `scoreNewJobsForUser`, which would rescore every unseen
   job on each capture.)
**Returns.** `{ ok, jobId, score, alreadyExisted }`.
**Acceptance.** Capturing a posting creates (or reuses) a `jobs` row with
`source_type 'extension'` and writes a `job_matches` row; the job appears in the
feed with a score; recapturing the same URL reuses the row (`alreadyExisted`);
capturing a posting Weavio already ingested (e.g. a USAJOBS job) reuses the
ingested row instead of inserting a duplicate.

**Built ✅** `POST /api/ext/capture` (`src/app/api/ext/capture/route.ts`) →
`saveCapture` (`src/lib/ext/save-capture.ts`). Body `{ page: RawPage }`,
validated by `rawPageSchema`; returns `{ ok, jobId, score, alreadyExisted,
title, company, location, looksLikeJob, extraction }` (the stored row's title
and employer when Weavio already had the job), 422 with `bad_url | no_title |
no_company`, 401/400/413/500 otherwise. Differences from the sketch above:
- **Captured jobs are private** (`CAPTURED_ORIGIN` in types.ts). `jobs` is
  global, and `scoreNewJobsForUser` scores every open job for every user, so a
  capture would have reached other people's feeds carrying content one user's
  browser supplied. Now nothing that reads the shared index includes them:
  `scoreNewJobsForUser` (the one change in `src/lib/matching/`), the onboarding
  preview and strong count (`applyPanelFilters`), `getIndexSize`, and the
  `onboarding_counts` RPC. The capturing user's own `job_matches` row is the
  only way a captured job reaches a feed.
- **Migration `20260924023824_captured_jobs_private`** (applied live):
  `ingest_jobs` replaces a capture with the feed's data when a feed later finds
  the same fingerprint (otherwise a private capture would hide a real listing
  from everyone), and a capture landing on a feed's row leaves it untouched (no
  reopening a closed listing). `onboarding_counts` skips captures. A hash index
  on `jobs.url` (4 MB) serves the lookup.
- **URL lookup** tries `urlLookupVariants` (canonical, trailing slash, explicit
  default port, the page's own URL) because stored URLs aren't canonical, and
  prefers a feed's row, then an open one; fingerprint is the fallback.
- **Scoring** keeps an existing `job_matches` score; otherwise `computeMatch`
  with an LLM cold start when the budget grants one (both LLM calls claim
  against `LLM_DAILY_CALL_CAP`).
- **Captured jobs close after `DEFAULT_STALE_DAYS`** (5) like any row nothing
  refreshes; recapturing reopens. Tracked jobs (1.5) stay reachable regardless.
**Verified live** (as the real account, cleaned up after): a USAJOBS page
reached through the `:443` URL reused the ingested row and returned its
employer, not the JSON-LD sub-office; a Workday split view inserted a private
row with the `/job/` URL and scored it; recapturing it reused the row in
0.7 s; a Greenhouse capture reused the ingested row. First captures take 3 to
6 s, mostly the cold-start LLM score. Migration behavior checked in a rolled-back
transaction: new capture, recapture refresh, feed promotion (content replaced,
synopsis cleared), capture on a closed feed row (unchanged), counts exclusion.
**Known limits:** captured content is trusted only for its own user, so a job
two users capture from the same URL is shared between them (the second sees the
first's reading); there is no per-user capture rate limit yet (Phase 4).

### Step 1.5 — Record to the tracker ✅
**Goal.** From the popup, add the captured job to the tracker at a chosen stage.
**Files.** extend the capture route (or `POST /api/ext/track`); popup stage picker
(Saved / Applied).
**Reuse the feed's exact pattern** (`src/app/feed/actions.ts`):
`applications.upsert({ user_id, job_id, stage }, { onConflict: 'user_id,job_id',
ignoreDuplicates: true })` then an advance-only `.update({ stage }).lt('stage',
stage)`. Stages: `saved | applied | interview | offer | closed`.
`application_events` is written by a DB trigger — nothing to insert.
**Acceptance.** Choosing "Applied" creates/advances the tracker card; the coach
readiness note and Practice link (Steps 10/18) attach to it automatically.

**Built ✅** `POST /api/ext/track` `{ jobId, stage: 'saved' | 'applied' }` →
`trackJob` (`src/lib/ext/track.ts`). The server side only; the popup's stage
picker ships with the popup flow in Step 1.6. One change from the sketch above:
- **It records a decision, as the feed does.** In the feed, Save and Applied are
  `decisions` rows: they set the job's `job_feed` status, train the learner
  (Applied is the strongest signal), and seed the tracker. A tracker-only write
  would leave the feed calling a job pending while the tracker says Applied, and
  the learner would never hear of it. So `trackJob` inserts `save` / `applied`
  and then seeds the card through `seedTrackerForDecision`, now shared with the
  feed (moved from `feed/actions.ts` to `src/lib/tracker/seed.ts`).
- A repeat is not a new event: Applied on a job already applied, or Saved on one
  saved or applied, records nothing (`alreadyRecorded`, from `job_feed` status),
  so one choice never nudges the learner twice. The card write still runs
  (advance-only, idempotent); the response reports the card's actual stage.
- Only a job in the user's feed (`job_matches` row) can be tracked: the
  authorization, since captured jobs are private and the service client
  bypasses RLS. 404 otherwise.
- Learning (`applyDecisionLearning`, which rescores the whole feed) runs in
  `after()`, so the popup doesn't wait on it.
**Verified live** on a captured Salesforce Workday job (deleted after, which
cascades its decisions, card and events; learning state untouched): Saved →
card saved, status save; Saved again → nothing recorded; Applied → card applied,
status applied; Applied again → nothing recorded; Saved after Applied → card
stays applied; an unknown job id → not_found.

### Step 1.6 — Popup result ✅
Show the match score, the chosen stage, and an "Open in Weavio →" deep link
(`/feed?job=<id>` or `/tracker`).
**Acceptance.** One click captures, scores, optionally tracks, and links back.

**Built ✅** The popup's connected view now runs the whole flow:
- **Save to Weavio** (or **Save anyway** when the page doesn't read as a
  posting) sends the `RawPage` to `/api/ext/capture`, with a "Reading the
  posting and scoring it" state (first saves take 3 to 6 s).
- **Saved card:** Weavio's own title, employer and location (the stored row when
  Weavio already had the job), the score with the web app's bands (Strong 75+,
  Good 60+, Low; `SCORE_BANDS` in `protocol.ts`, kept equal to
  `src/components/ui.tsx` by a test), and "Saved to your feed" / "Already in
  Weavio". No résumé: "Add your résumé in Weavio to see how well this matches."
- **Tracker:** Saved / Applied toggle (`/api/ext/track`); Applied never goes back
  to Saved; past Applied it reads "On your tracker · Interviewing" instead.
- **Open in Weavio** → `feedPath(jobId, status)`: the tab the job's status files
  it under, plus `?job=`. The feed now lands on the page that holds a linked job
  (`linkedPage`, `src/app/feed/linked.ts`), including a job folded into another
  listing's card; before, `?job=` only opened a job already on page 1. **View
  tracker** once it has a card.
- The capture response now carries `status` (from `job_feed`) and
  `trackerStage`, so the popup knows where a job already stands. Shared response
  shapes live in `src/lib/ext/protocol.ts`, compiled by both sides.
- **Session memory** (`extension/src/saved.ts`, `chrome.storage.session`): the
  popup closes when the user clicks into the page to apply; reopening it on the
  same posting shows it saved, with its tracker buttons, rather than Save again.
- Failures: a refused page shows Weavio's reason; a server or network error
  keeps the token and allows a retry; a revoked token disconnects with a
  notice.
**Verified** in the dev harness (new, existing at Interviewing, no score,
refused, server error, revoked token, not a job, unreadable page; light and
dark) and live on a Workday job through capture → Applied → recapture (status
applied, link to the Applied tab), deleted after. The popup itself still needs
a run in real Chrome.

### Step 1.7: a capture adds the employer's board to the shared index ✅
**Why.** A single captured job stays private (Step 1.4): its content may come
from one user's browser, and nothing keeps it fresh. But a capture on a
Greenhouse, Lever or Ashby URL names the employer's whole board, and a board
imported as a shared source gives every user all of that employer's jobs,
with open and close tracking, through the normal feeds. Most captures on those
ATSes then stop being private rows at all: the next import finds the same
fingerprint and replaces the capture (`ingest_jobs`, Step 1.4 migration).
**How (reuse discovery, no parallel path).** Discovery already turns a
`(platform, slug)` into a shared source: `processCandidates`
(`worker/registry/candidates.ts`) validates the board against its ATS API, runs
the recruiting-agency gate (`classifyCompany`, `agency_block_list`), and inserts
a `companies` row; `promoteAllowedCompanies` (`worker/registry/promote.ts`)
creates the global `job_sources` row.
- **Capture side (the web app):** after a capture resolves to a known board,
  record the candidate: add `'extension'` to the `company_discovery_source`
  enum and insert a `companies` row `(ats_platform, ats_slug, discovered_via
  'extension')` with pending status, ignoring the unique-index conflict when
  the board is already known. Board slug from the URL (`jobs.lever.co/<slug>`,
  `jobs.ashbyhq.com/<slug>`, `job-boards.greenhouse.io/<slug>`). Nothing is
  fetched in the request.
- **Worker side:** the next discovery run validates and gates pending
  `'extension'` candidates through `processCandidates` and promotes them like
  any other. Same rules, same block list; an agency's board is never promoted.
- Anonymous: the `companies` row records that *a* capture found it, never who.
**Costs.** A board can add a few hundred rows (the table's size is tracked in
`docs/ROADMAP.md`, "Delete dead listings"). The privacy policy (Phase 4) says a
capture can add an employer's public board to Weavio.
**Acceptance.** Capturing a job on a Lever board Weavio doesn't import creates a
pending `companies` row; after a discovery run the board is a global source and
its jobs reach other users' feeds; capturing on an already-known board changes
nothing; an agency board stays blocked.

**Built.** One change from the sketch: a **queue table**, not a pending
`companies` row. Discovery skips any board that already has a companies row
(`existingSlugs`), so an unvalidated row would never be checked.
- **Migration `20260924034646_board_candidates`** (applied live):
  `'extension'` in `company_discovery_source`; `board_candidates (ats_platform,
  ats_slug, first_seen_at, captures)`, service-role only, limited to
  greenhouse / lever / ashby and slug-shaped names; `queue_board_candidate`
  skips boards discovery already knows and bumps `captures` on a repeat. No
  user is recorded.
- **Capture side** (`saveCapture`, best effort): `boardFromUrl` on the page URL
  and the saved job's URL, then the RPC. `extractSlug` moved from the worker to
  `src/lib/ingestion/board-url.ts` (the worker re-exports it) so the web app and
  discovery share one parser; the capture list adds `jobs.lever.co`, which
  Common Crawl can't see (Lever blocks its crawler), so captures are the only
  way new Lever boards enter discovery.
- **Worker side** (`worker/registry/board-queue.ts`): the **daily ingest** run
  drains up to 50 queued boards first (most-captured first), drops the ones
  discovery already knows, runs the rest through `processCandidates(...,
  'extension')` unchanged, and promotes with `promoteAllowedCompanies`, so a
  board captured today is ingested in tomorrow morning's run. Settled boards
  leave the queue; a transient failure stays for the next run. Non-fatal: a
  queue failure never costs the day's ingest.
**Verified live** (all cleaned up after): a Spotify Lever capture queued
`lever:spotify`, a second capture made it `captures 2`, a Palantir capture (a
known board) queued nothing; a drain over a made-up Greenhouse board and a
known one dequeued both, recording the made-up one as `unreachable`,
`discovered_via 'extension'`. The positive path (valid → allowed → promoted →
ingested) is discovery's own, unchanged.

### Step 1.8: Workday import adapter ✅
**Why.** Workday runs careers sites for the largest employers (NVIDIA,
Salesforce, Target, Adobe were tested) and has no adapter, so Step 1.7 can't
add its boards and Workday captures stay private.
**How.** `src/lib/ingestion/adapters/workday.ts` (a new source type: enum value,
`JOB_SOURCE_TYPES`, registry, per the `JobSourceAdapter` doc). Config: tenant,
`wdN` host number, site. List through the public search endpoint
(`POST /wday/cxs/<tenant>/<site>/jobs`, `{ limit, offset, searchText,
appliedFacets }`, verified live 2026-09-23; `total` for paging), then read each
posting through the per-job endpoint the capture resolver already parses
(reuse its parser and `workdayEmployer`). Politeness matters: one request per
posting, so cap per run and page gently. Some tenants answer the list request
differently (Walmart did); the adapter reports that as a run error rather than
guessing. Then add `'workday'` to discovery (`DiscoverablePlatform`,
`sourceConfigFor`) so Step 1.7 covers Workday captures.
**Acceptance.** A Workday source ingests a tenant's postings with brand-name
employers and `/job/` URLs; a Workday capture on an unknown tenant becomes a
candidate and, once promoted, a shared source.

**Built.** `src/lib/ingestion/adapters/workday.ts`, source type `workday`
(migration `20260924035816_workday_source`, applied live).
- Config: `site_url` (the careers site, or any posting on it), optional
  `company_name` and `search`. Lists newest first, 20 per request (Workday
  rejects more), up to the runner's per-source limit, then reads each posting
  through the capture resolver's parser, so an imported job and a captured one
  are identical (verified live: same fingerprint, same URL). That is what lets
  the import replace a private capture.
- Errors say what's wrong: 404 = no such site, 422 = wrong tenant or `wdN`; a
  posting withdrawn mid-run is skipped; all failing is a run error.
- **Does not use `ctx.since` to skip older postings**, unlike the Greenhouse,
  Lever and Ashby adapters. Staleness closes what no source reports for 5
  days, so a source must report every posting it still sees. The other
  adapters had that skip and were closing live jobs; fixed 2026-09-23
  (`touch_jobs`, `splitForCap`).
- Board key `tenant/wdN/site`, lowercased (Workday matches the site
  case-insensitively, verified live), in `board-url.ts` with
  `workdaySiteFromUrl` / `workdaySiteFromSlug`; the capture resolver now uses
  the same parser. `boardFromUrl` covers Workday, so a Workday capture queues
  its board (Step 1.7).
- Discovery: `validateBoard` takes a per-platform request (Workday's is a
  one-result POST; its 422 is a confident miss), `promoteAllowedCompanies`
  creates `workday` sources (`site_url` only, named by tenant), and the queue
  drain accepts Workday. Name-based seeding can't guess Workday boards (they
  need `wdN` and the site), so captures are how they enter.
- `pageToIngestedJob` and its helpers moved to `page-to-job.ts` (no LLM, no
  server-only import) so the worker can load them; `capture.ts` re-exports.
**Verified live:** 5 NVIDIA and 5 Adobe postings in about 3 s each, brand
names, `/job/` URLs; `validateBoard` says valid (1,508 roles) for Salesforce and
not_found for a made-up tenant and site; the queue accepts `workday` slugs and
rejects malformed ones; a `workday` job source inserts.

**Later, if needed:** share single captures whose content came from an ATS API
(`extraction: 'ats'`) where no board import exists. Page-text and
extension-supplied JSON-LD captures stay private unless the server fetches and
confirms the page itself, which needs a hardened fetcher (private-address
blocking, size and time limits) because the URL is user-supplied.

---

## Phase 2 — Tailored résumé for Pro/lifetime, with format choice and drag-to-upload

Two facts from the codebase shape this phase:
- **The tailor resolves the user from the session, not a parameter.** The action
  is `tailorResume(jobId: string, mode: 'polish' | 'rewrite')`; it calls
  `supabase.auth.getUser()` internally and fetches the `jobs` row, the
  `job_matches` row, the latest `resumes` row, and the `profiles` row itself. A
  token-authed route has no cookie session, so it cannot call it as-is (Step 2.2).
- **Nothing renders a file server-side.** `tailorResume` returns structured
  `TailorContent` only. DOCX is built **client-side** in
  `studio/resume/TailorClient.tsx` (`downloadDocx`, hand-rolled OOXML + `jszip`);
  there is **no PDF** anywhere, and `src/lib/documents/render-shared.ts` is unused.
  So the file bytes are net-new work (Step 2.3).

Tailoring requires a captured `jobId` (it reads that job's row and match) — so
Phase 1 capture runs first, and the popup's "Tailor" acts on the returned `jobId`.

### Step 2.1 — Per-user plans (prerequisite) ✅
**Goal.** A Pro/lifetime entitlement the server can read per user.
**Why.** Today `ACTIVE_PLAN = 'beta'` is a hardcoded constant and there is **no
per-user plan lookup** — every account is beta, and `tailored_pairs` is
`Infinity` there.
**Files.** migration `profiles.plan text not null default 'beta'` (values
`beta | pro | lifetime`); in `src/lib/entitlements/limits.ts` add `pro`/`lifetime`
plans to `ENTITLEMENTS` and replace the `ACTIVE_PLAN` path with a
`planForUser(...)` + `limitFor(plan, key)` lookup, beta as default. No billing yet
(Stripe is deferred in ROADMAP) — the plan is set by an admin grant for now.
**Acceptance.** A user's plan resolves server-side; beta users are refused
tailoring, granted users allowed; **the coach's beta caps are byte-for-byte
unchanged** (this module is shared).

**Built.** Two changes from the sketch:
- **A `user_plans` table, not `profiles.plan`** (migration
  `20260924043907_user_plans`, applied live). Users update their own
  `profiles` row from Settings, so a plan column there would have been
  theirs to set. `user_plans (user_id, plan, granted_at, note)`: users can
  read their own row, only the service role writes (verified: a signed-in
  user's insert, update and delete are all denied). No row is beta, so every
  existing account is unchanged.
- **A new entitlement, `extension_tailor`**, rather than gating
  `tailored_pairs`: beta keeps unmetered tailoring in the web builder; only
  the extension's tailor is Pro/lifetime. Beta 0, Pro and lifetime unmetered
  (the daily LLM ceiling still applies). Pro and lifetime otherwise match beta,
  so coach caps are unchanged for everyone; raise them in `limits.ts`.
- `limits.ts`: `PLANS`, `Plan`, `isPlan`, `limitFor(key, plan = 'beta')`,
  `allows(plan, key)`; `ACTIVE_PLAN` is gone. `plan.ts`: `planForUser` fails
  closed to beta (a read error can't grant a paid feature). `claimEntitlement`
  and `entitlementStatus` use the user's plan; a limit of 0 refuses without a
  database call.
- **Granting a plan:** `npm run grant-plan -- <email> <beta|pro|lifetime>
  [note]` (`worker/grant-plan.ts`, service role). `beta` removes the row.
**Verified live:** granting Pro to the owner's account made the server report
Pro and allow extension tailoring; granting beta reverted it (left on beta).

### Step 2.2 — Refactor the tailor to accept an explicit user ✅
**Goal.** Make the tailor callable from a token-authed route without a cookie.
**Files.** In `src/app/studio/resume/actions.ts`, extract the core into
`tailorResumeForUser(supabase, userId, jobId, mode): Promise<TailorResult |
TailorError>` (the current logic, with `userId` and the client passed in). The
existing `'use server' tailorResume(jobId, mode)` becomes a thin wrapper that
resolves the user and calls the core.
**Acceptance.** The web résumé builder is unchanged; the core is callable with an
explicit `userId` + a service client.

**Built.** `tailorResumeForUser(supabase, userId, jobId, mode)` lives in
**`src/lib/resume/tailor.ts`** (server-only), not in `actions.ts`: every export
of a `'use server'` file is a Server Action the browser can call, so a core
taking a user id there would let any signed-in user tailor as anyone. The
types (`TailorContent` and friends) and the two tailor prompt builders moved
with it; `actions.ts` re-exports the types, so `TailorClient` is untouched, and
`tailorResume` resolves the session user and calls the core. Checked
byte-for-byte against the previous file: the prompts, types and tailor body are
identical apart from `user.id` becoming `userId`.
**Verified live** with the service client and the owner's id (the route's
shape): a full polish tailor for the top match (5 roles, 14 bullets, ATS 72),
saved to that user's documents (draft deleted after); an unknown user id got
"No resume found", not anyone's data. **It took 53 s.** Step 2.4 sets an
explicit `maxDuration` (120) and the popup needs a patient loading state.

### Step 2.3 — Shared résumé renderers (DOCX extracted, PDF new) ✅
**Goal.** Produce real PDF/DOCX bytes from `TailorContent`, callable server-side.
**Files.**
- `src/lib/documents/docx.ts` — lift the OOXML+`jszip` builder out of
  `TailorClient.tsx` into `buildResumeDocx(content: TailorContent):
  Promise<Uint8Array>` (`jszip` runs in Node), and point `TailorClient` at it too
  (removing the duplication).
- `src/lib/documents/pdf.ts` — new `buildResumePdf(content): Promise<Uint8Array>`
  using **`pdf-lib`** (pure JS, works on Vercel serverless and in the browser;
  one new dependency), laying out the `TailorContent` sections.
**Acceptance.** Both builders produce openable files from a sample
`TailorContent`; the web DOCX download uses the shared builder and is unchanged.

**Built.**
- `src/lib/documents/docx.ts`: `buildResumeDocx(content): Promise<Uint8Array>`
  and `DOCX_MIME`, the builder moved out of `TailorClient.tsx`, which now loads
  it on click and only turns the bytes into a download. **Two layout fixes**,
  so the web download changes too: the date tab stop was set for 1" margins
  on a 0.75"-margin page (dates stopped half an inch short of the right edge),
  and paragraph properties were out of the order WordprocessingML requires
  (tabs, spacing, jc), which readers that validate it ignore. The page size is
  now set to Letter explicitly. Checked in Microsoft Word itself (exported to
  PDF): dates flush right. macOS Quick Look ignores right tab stops either
  way, so it's not a fair preview.
- `src/lib/documents/pdf.ts`: `buildResumePdf(content)` with `pdf-lib` (new
  dependency) and `PDF_MIME`. Same layout as the .docx: Letter, 0.75" margins,
  Helvetica, ALL-CAPS section headers over a rule, dates flush right (the left
  side wraps clear of them), bullets with a hanging indent, a role's heading
  kept with its first bullet, pages added as needed; cover letter and raw-text
  fallbacks as in the .docx; title and author set. The standard fonts only
  cover WinAnsi, so other characters map to near equivalents (`≥` to `>=`,
  accents dropped where that leaves a known letter) or `?`, never an error.
**Verified:** tests round-trip both files through Weavio's own résumé reader
(`extractText`, the upload path): text present and, for the PDF, in reading
order; Letter size; multi-page flow; character mapping; markup escaped in the
.docx. Rendered and inspected a full sample résumé in both formats.

### Step 2.4 — The tailor endpoint ✅
**Goal.** Captured `jobId` + the user's résumé → a tailored file in the chosen
format.
**Files.** `src/app/api/ext/tailor/route.ts`.
**Request.** `{ jobId, mode: 'polish' | 'rewrite', format: 'pdf' | 'docx' }`.
**Pipeline:** validate token → `userId` → **plan must be pro/lifetime** (2.1),
else `{ ok: false, error: 'upgrade' }` → `claimLlmCalls` → require the résumé
exists, else `{ ok: false, error: 'no_resume' }` (popup deep-links to Settings) →
`tailorResumeForUser(service, userId, jobId, mode)` (2.2) → render with
`buildResumePdf` / `buildResumeDocx` (2.3) by `format` → return the bytes
(`application/pdf` or the DOCX mime) + a suggested filename.
**Acceptance.** A Pro user gets a valid, openable PDF and a valid DOCX for the
same captured job, both grounded in their real résumé (the tailor's fact
discipline carries through); a free user is refused server-side.

**Built.** `POST /api/ext/tailor` (`maxDuration` 120) → `tailorForExtension`
(`src/lib/ext/tailor.ts`). Order, cheapest refusal first so a refused request
spends nothing: plan (`allows(plan, 'extension_tailor')`, else 402 `upgrade`)
→ the job in the user's `job_matches` (404 `not_found`; the authorization, as
captured jobs are private) → a résumé on file (409 `no_resume`) → AI configured
(503 `unavailable`) → the `extension_tailor` allowance, then one call from the
daily LLM ceiling (429 `limit`) → `tailorResumeForUser` (502 `tailor_failed`
on failure) → `buildResumePdf` / `buildResumeDocx`. A 200 is the file itself:
`Content-Type`, `Content-Disposition` with `Name_Resume_Company.pdf` (ASCII),
and `X-Weave-Filename`, `X-Weave-Ats-Score`, `X-Weave-Document-Id`
(`TAILOR_HEADERS` in protocol.ts, with `ResumeFormat`, `TAILOR_MODES` and
`TailorFailureCode`). The tailored résumé is saved to the user's documents like
a Studio tailor.
**Verified live** (owner's account, granted Pro for the test then returned to
beta, draft deleted): beta refused with 402 before any spend; a job outside the
feed refused with 404; as Pro, a 24 KB PDF of the real résumé tailored to the
top match in 50 s, read back by Weavio's résumé reader. Unit tests cover every
refusal and that none of them reaches the LLM claim or the tailor.

### Step 2.5 — Format selector in the popup ✅
**Goal.** The user chooses the format before generating.
A **segmented `PDF | DOCX` toggle** — the clearest control for two named formats,
and it scales if a third (plain text) is added; a slider reads worse for discrete
options (recommend the toggle, your call). The value is sent as `format` and
remembered in `chrome.storage` as the default.
**Acceptance.** Flipping the toggle and generating produces the matching file
type; the choice persists.

**Built.** Once a job is saved, the popup's **Tailored résumé** section:
format (PDF | Word) and style (Light polish | Full rewrite) toggles,
remembered in `chrome.storage.local`; **Tailor my résumé**; a file card with
name, format, style and ATS match, and **Download**; **Tailor again as …**.
Refusals read as they should: `upgrade` says it's part of Pro, `no_resume`
links to `/settings/resume`, anything else offers a retry. One change from the
sketch: **the background worker runs the tailor, not the popup**
(`extension/src/tailor-jobs.ts`, `background.ts`). A tailor takes about a
minute and a popup closes the moment the user clicks back into the page, which
would cancel the request after the server had already spent the LLM call. The
worker records `running` / `done` (the file, base64) / `failed` (with Weavio's
code) in `chrome.storage.session` per job, the popup follows it live through
`storage.onChanged`, and reopening the popup shows the file. A second request
while one runs is ignored, so a double click never pays twice; a run cut off
for over 3 minutes can be retried. The worker pings an extension API every 20 s
while a tailor is in flight, since Chrome stops an idle worker after 30 s and a
pending fetch doesn't count. Downloads use an `<a download>` on a blob URL (no
`downloads` permission). The option toggles are styled as selections (outlined),
so the only filled button is the action.
**Verified** in the dev harness (the harness plays the worker): tailor as Word,
the running state, the file card, the download named
`…_Resume_Acme_Corp.docx`, the Word preference saved; upgrade, no-résumé (link
opens `/settings/resume`) and failure states. Unit tests cover the job runner
(including no double runs and stale retries), base64 and the API client. Still
to do in real Chrome: a live tailor end to end.

### Step 2.6 — Drag the résumé into the site's uploader ✅
**Goal.** Get the generated file into the job site's own upload control.
**Files.** `extension/content/dropchip.ts`.
The popup fetches the bytes from `/api/ext/tailor` and hands them to the content
script, which builds a `new File([bytes], filename, { type })`.
**Primary technique — user-initiated drag (most compatible):** the content script
injects a small draggable chip into the page ("⬇ Drag your tailored résumé"); on
`dragstart` it attaches the `File` to `dataTransfer`. The user drops it on the
site's dropzone, which receives a genuine, user-initiated drop with a real file.
The chip must be **in the page** (content script), not the popup — you cannot drag
from the popup into the page.
**Fallback — download + browse (always present):** a Download button hands over
the file; the user picks it with the site's normal dialog. Ships on 100% of sites.
**Optional per-site enhancement:** for a tested `<input type="file">`, set
`input.files` from a `DataTransfer` and dispatch `change` to auto-attach. Do NOT
rely on this generally — it breaks on custom/React/SDK uploaders (Appendix A).
**Acceptance.** On a standard dropzone the chip attaches the file; on any site the
download fallback works.


**Built.** `extension/src/dropchip.ts` (`showDropChip`), injected from the
popup's **Use it on this page** (`activeTab` + `scripting`), adds a card in the
page's corner inside a shadow root. The order of the plan flipped, on evidence:
- **Attach to this application is the primary path.** Tested live 2026-09-24
  on real application forms: Greenhouse and Ashby hide their file inputs as
  1x1 elements behind buttons with no drop target at all, so dragging can't
  work there; setting the input's files and firing `input`/`change` was taken
  by all three (Greenhouse showed the file with a remove control, Lever showed
  it and began its own résumé parse, Ashby showed it under Resume with Replace).
  Nothing was submitted. The field is chosen by label and surroundings (résumé,
  CV) against cover letter, transcript, portfolio, photo, and Ashby's "Autofill
  from resume" uploader; on Ashby it picked Resume (5) over autofill (0) and
  cover letter (-5). No clear match: it says so and suggests dragging.
- **Dragging the card** stays as the second path, for sites with a real
  dropzone: the card's `dragstart` carries the file. An automated drag onto
  Lever's input started but didn't attach in the test browser, which doesn't
  settle what a real mouse drag does; it isn't relied on.
- **Download** in the card and in the popup, always.
- `saved.ts` `pageKey`: a posting's application page (`/apply`,
  `/application`, Workday's `/apply/...`) counts as the posting, so the popup
  on Lever's or Ashby's form page still finds the job and its tailored file.
**Verified** in the dev harness with a mock form (`?form=1`): Use it on this
page closes the popup and shows the card; Attach fills Resume/CV and leaves
Cover letter empty. Not covered: forms inside a cross-origin iframe (a company
page embedding Greenhouse), which `activeTab` can't reach; Download covers
them until the Phase 3/4 per-ATS host permissions.

---

## Phase 3 — Autofill the application

Autofill is the most maintenance-heavy feature and the one most bounded by the
site. Treat it as assistive, never autonomous.

### Step 3.1 — The application profile ✅
**Goal.** A single source of truth for the fields employers ask that the résumé
does not carry.
**Files.** migration for an `application_profile` (name, email, phone, location,
LinkedIn/GitHub/portfolio URLs, work authorization, sponsorship needed,
optional EEO self-ID the user may leave blank); a Settings page to fill it once.
The résumé signal supplies work history; this supplies the form-header fields.
**Confirmed need.** `profiles` carries only `full_name`, `email`, and `locations`
— there is **no phone and no links column** anywhere structured (they exist only
inside the résumé's `raw_text` or the LLM-derived `TailorHeader`). So this store
is required, not optional, for autofill to have a reliable source.
**Acceptance.** The user fills it once; the endpoint can return it (scoped to the
token's user) for the extension to use.

**Built.** Migration `20260924073003_application_profiles` (applied live):
`application_profiles`, one row per user (RLS: own select, insert, update;
verified a user can't write another's row): first, last and preferred name,
pronouns, email, phone, city, region, country, postal code, LinkedIn, GitHub,
portfolio and website, and three yes / no / not-set answers (authorized to
work, needs sponsorship, willing to relocate). **One change from the sketch:
no self-identification answers are stored.** `eeo_decline` only asks autofill
to choose "I don't wish to answer" on gender, race, veteran and disability
questions; anyone who wants to answer does so on the form. Weavio never holds
that data.
- **Settings → Applications** (`src/app/settings/applications/`): the form,
  saved by `saveApplicationProfile` (zod: blanks become not-set, bare links get
  `https://`, bad email, phone or links are refused). Until the first save it
  opens on a draft from what Weavio knows, and says so: the account's name and
  email, else the résumé's first line for the name, and the résumé's contact
  lines for phone, LinkedIn, GitHub and home city
  (`src/lib/application-profile.ts`). Not the job-preference locations: forms
  ask where someone lives. `SaveBar` takes optional wording, since this page
  doesn't rescore.
- **`GET /api/ext/profile`** returns `{ ok, profile }` for the token's user,
  null until saved (`ApplicationProfileData` in protocol.ts, re-exported as
  `ApplicationProfile` from types.ts).
**Verified:** unit tests for validation and every draft source; the draft run
on the owner's real data filled name, email, phone, LinkedIn and city from the
résumé; RLS checked in a rolled-back transaction. The page itself needs a
signed-in look.

### Step 3.2 — Fill the form ✅
**Goal.** Populate matching fields on the application page for the user to review.
**Files.** `extension/content/autofill.ts`; a `GET /api/ext/profile` route.
Generic path: match inputs by `label`, `name`, `autocomplete`, and `placeholder`
to profile fields; fill text inputs, selects, and simple widgets, dispatching the
events frameworks need to register the change. Known-ATS overrides handle
Workday/Greenhouse/Lever/Ashby field maps.
**Hard rules:** never fill credential or payment fields; **never auto-submit** —
fill, then let the user check and click submit; leave anything ambiguous blank
rather than guessing.
**Acceptance.** On a supported ATS, name/email/phone/location/links fill
correctly and nothing is submitted automatically; on an unknown site, it fills
what it can and skips the rest without error.

**Built.** `extension/src/autofill/` (bundled to `dist/autofill.js`, injected
only on the popup's **Fill in my details** click, then called with the
profile from `GET /api/ext/profile`, built in 3.1). One generic filler, no
per-ATS code: the three ATSs tested all yielded to it.
- `fields.ts` (pure, unit-tested) classifies a field from its label, then
  name / id / placeholder, `autocomplete` and input type, and picks options:
  yes / no (exactly one option starting with the word), the decline option,
  a value by any spelling ("TX" and "Texas", "USA" and "United States", a phone
  picker's "United States +1" but not "United States Minor Outlying Islands
  +1"), and a place in the right region. Refusal comes first: credentials,
  payment, government ids, pay and birth dates are never filled; labels about
  someone else (company, reference, manager, school) are left unless it's an
  eligibility question naming the employer.
- `fill.ts` does the DOM work: only empty, visible, enabled fields; the native
  value setter plus input / change so React registers the value; native
  selects; radio groups by their question; react-select dropdowns opened with
  a full pointer / mouse click sequence (focus alone doesn't open them while
  the popup holds focus), typing to filter place pickers; and place boxes that
  search on key events (Lever), where it picks the new suggestion in the right
  region and counts the field only if the value stays after blur. Labels come
  from `<label>` (rendered text only, controls removed), `aria-labelledby`,
  `aria-label`, a sole fieldset legend, or the title beside the control
  (Ashby's labels point at a wrapper id). Filled fields get a green outline
  until focused.
- The popup's **Application** section: "Add my details" when nothing is saved,
  otherwise the list of what was filled; "Fill again" for a multi-step form.
**Never:** submit, check a box (consent, terms, ethnicity lists), fill a free
text question, upload, or overwrite what the user typed.
**Verified live** (the bundle run in the page with a test profile):
Greenhouse (Twilio) 10 fields, including Country from the phone picker,
Location (City) as "San Francisco, California, United States", work
authorization Yes and gender "I don't wish to answer", leaving "source of your
right to work" and the consent boxes; Lever (Meds) 6, including Current
location picked from Lever's own suggestions (its hidden `selectedLocation`
set), leaving Current company; Ashby (Halter) 8, including "Where are you
located?", work authorization and gender, leaving SMS consent, age, ethnicity
and salary. Harness `?form=1` covers the refusals and the popup states.
**Workday (2026-09-26):** the application sits behind a per-employer sign-in
(checked live on NVIDIA: Autofill with Resume goes straight to Sign In), so it
was built against a harness mock (`?form=workday`) of Workday's conventions
(`data-automation-id` fields with `<label for>`, list-button dropdowns showing
"Select One" whose options render elsewhere in the page, the
`file-upload-input-ref` upload box). Attach puts the résumé into Autofill with
Resume and names it by its nearest text; on the posting it explains the path.
Fill gained list-button dropdowns (country, state, the eligibility questions,
self-identification), leaving the ones the profile doesn't cover (phone device
type, how you heard, previous worker). Still to confirm on a real signed-in
application.
**Not covered yet:** iCIMS and the rest, forms inside another site's iframe (activeTab
reaches only the top frame), and the real-Chrome run.

---

## Phase 4 — Hardening and distribution

### Step 4.1 — Limits, errors, and observability ✅
Rate-limit per token; keep the `claimLlmCalls` spend backstop on capture and
tailor; return friendly errors the popup can show; log with a request id for
support.

**Built.** Every `/api/ext/*` route now runs in `extRoute` (`src/lib/ext/route.ts`):
a request id, token auth, the rate limit, and a catch-all 500.
- **Rate limits, per account rather than per token** (so minting more tokens
  doesn't raise them), per hour: 60 saves, 12 tailors, 120 tracker changes,
  600 reads (`me`, `profile`). Set far above real use, so only a runaway
  script or a leaked token meets them. Counted in Postgres (migration
  `20260924185616_extension_rate_limits`, applied live): one row per (user,
  bucket), a fixed window opened by the first request, updated atomically by
  `hit_extension_rate_limit` (service role only; RLS on, no policies). Over
  the limit: 429 `rate_limited`, `Retry-After`, and a message saying how long
  to wait, which the popup shows. If the counter itself fails, the request is
  allowed and logged: spend has its own caps, and a counter outage shouldn't
  become a total one.
- **Spend backstops kept:** `claimLlmCalls` on capture and tailor, and the
  monthly tailor entitlement, unchanged.
- **Request ids:** every response, including a 401 or 429, carries
  `X-Weave-Request-Id`, and each log line reads
  `[ext-<route>] <id> user=<uuid> <what happened>`. The popup (and a failed
  tailor) ends a server error with "(Reference <id>)".
- **Friendlier errors:** the 503s now say "Weavio is briefly unavailable";
  `/api/ext/me` shows the server's message instead of a generic one.
**Verified:** the SQL in a rolled-back transaction (limit, reset after the
window, independent buckets, bad bucket refused, not callable by signed-in
users); unit tests for the wrapper and the client's reference handling; live
against the dev server with a temporary token (since deleted): ids on 200, 400
and 401, and a 429 with `Retry-After` and its log line once the `read` counter
was set to its limit, while `track` still answered. Harness: `?save=error`
shows the reference, `?save=limited` the wait.

### Step 4.2 — Permissions review and privacy policy ✅
Scope `host_permissions` to the job domains actually supported plus Weavio.
Publish a privacy policy (what the extension reads and sends). These drive store
approval and user trust.

**Permissions review.** The sketch above expected job-site host permissions;
none are needed. Everything on a job page happens on the user's click through
`activeTab`, so the extension still installs with no "read and change your data
on websites" warning. The manifest now asks for exactly:

| Permission | Why (the justification to paste into the store form) |
|---|---|
| `activeTab` | Reads the job posting on the tab where the user clicked the icon, and puts the tailored résumé or their application details on that page, only after that click. |
| `scripting` | Runs the bundled page reader, résumé card and form filler in that tab (`chrome.scripting.executeScript`). No remote code: every injected script ships in the package. |
| `storage` | Keeps the connection token (`storage.local`) and, until the browser closes, the tailored file and recently saved pages (`storage.session`). |
| Host: the Weavio origin only | Calls Weavio's own API (`/api/ext/*`) with the user's token. |
| `externally_connectable`: the Weavio origin | One-click connect: the Weavio settings page hands the new token to the extension. |

Also added: `minimum_chrome_version: 102` (`storage.session` needs it; older
Chrome would have failed silently) and `homepage_url`. Still deferred, as
above: `optional_host_permissions` for forms embedded from another site, asked
for at runtime only if that becomes worth it.
**Single purpose** (the store asks): save jobs from any career site to your
Weavio job search, and help apply to them with your tailored résumé and your
details.

**Privacy policy.** `/privacy` (`src/app/privacy/page.tsx`), public, covering
the whole site with a section on the extension, written from what the code and
database actually do (checked 2026-09-24): what's collected, what the
extension reads and sends and when, the Chrome Web Store Limited Use
statement, the processors (Supabase in us-east-1, Vercel, Anthropic, Groq and
Deepgram for voice practice, Google sign-in), retention (events 90 days,
backups 7 days after deletion), and choices. Operators: Jesse Briggs and James
Boatman. Linked from the landing page, the sign-in pages, Settings → Account
and the popup. **The contact address is still to set:** the
`PRIVACY_CONTACT_EMAIL` environment variable in Vercel; until then the page
says it's being set up. Set it before submitting to any store.

**Delete account** (the policy's way to delete your data): Settings →
Account. Type your email to enable the button; Weavio removes the résumé files
from Storage, then `delete_my_account()` (migration
`20260924192247_delete_my_account`, applied live) deletes the jobs only this
user captured with the extension and the auth user, which cascades to every
user-owned table (all 21 checked). Signed out and sent to the login page with
a confirmation. CLAUDE.md's append-only rule on `decisions` now names this as
its one exception.
**Verified:** the deletion rehearsed in a rolled-back transaction with a
throwaway user (user and all rows gone, the capture only they had deleted, a
capture shared with another user and a feed job kept, anonymous and
signed-out callers refused); unit tests for the file removal and its order;
`/privacy` rendered signed out on desktop and mobile; the login confirmation;
the popup link. The Account page itself needs a signed-in look.

### Step 4.3: Distribution (store listings)
**Why stores, not a download.** Chrome, and Edge by default, don't install
extensions from outside their stores for ordinary users; a downloaded package
only loads through Developer mode → Load unpacked, which warns on every launch,
never auto-updates, and loses non-technical users at setup. The web app's part
is a link to the listing, not a file.

**Channels, in order.**
1. **Chrome Web Store, unlisted** (installable only through the link): the
   testing channel. Real install, automatic updates, invisible to search.
   One-time $5 developer fee; review is usually hours to a few days on today's
   light permissions. Brave, Arc, Opera and Edge install from it too.
2. **Chrome Web Store, public** once testers are happy.
3. **Edge Add-ons** (free, same package), optional given (1).
4. **Firefox Add-ons** (free): `background.scripts` instead of a service
   worker, a `browser_specific_settings` id; no `externally_connectable`, so
   Firefox users connect by pasting a token (already supported).
5. **Safari** last: `xcrun safari-web-extension-converter` wraps the extension
   in a macOS/iOS app shipped through the App Store; Apple Developer Program
   $99 a year. Also the only route to iPhone Safari.
Until (1), a tester gets a zip of `extension/dist` and the README's Load
unpacked steps.

**Checklist before the first submission.**
- **Custom domain first.** The API origin is baked into every build (bundle
  and `host_permissions`). Publishing on `jobmatch-phi-azure.vercel.app` and
  moving later forces an update and breaks anyone who hasn't taken it. Point
  `PROD_BASE` in `extension/build.mjs` at the final domain.
- **Icons:** the manifest has none yet (Chrome shows a letter). 16, 32, 48 and
  128 px, plus `action.default_icon`.
- **Privacy policy page** on Weavio (Step 4.2): what is read (the page the user
  clicks the icon on), what is sent (that page's job content, to Weavio only),
  what is stored (the token, locally), and that a capture is private to its
  user. The store's data-use form must match it.
- **Manifest:** drop `key` (the store assigns the ID); add the store's ID to
  `WEAVE_EXTENSION_IDS` in Vercel so one-click connect accepts it
  (`src/lib/ext/extension-ids.ts`).
- **Listing:** name, short and long description, category (Productivity),
  1280×800 screenshots of the popup (the dev harness renders every state),
  single-purpose statement, support contact.
- **Web app:** Settings → Extension gets an "Add to Chrome" button to the
  listing (and the Firefox one when it exists), detected by browser.

**Review risk to plan around.** Phase 3's access to ATS domains
(`optional_host_permissions`) draws more scrutiny than today's `activeTab`
plus one host. Request it at runtime when the user turns on on-page features,
and describe it in the listing before submitting the version that adds it.

**Acceptance.** A tester installs from an unlisted Chrome Web Store link, gets
updates without doing anything, and connects in one click from the production
domain.

**Built (the part that doesn't need the developer account).** What's left is
yours: the domain decision, `PRIVACY_CONTACT_EMAIL`, the developer account and
the submission, all walked through in `extension/store/LISTING.md`.
- **Icons:** the Weavio mark from the site (`static/icons/icon.svg`), rendered
  to 16, 32, 48 and 128 px by `scripts/icons.mjs` (headless Chrome), the 128
  padded to the store's 96px artwork; in the manifest as `icons` and
  `action.default_icon`. The popup header now draws the same mark instead of a
  clay square.
- **Package:** `npm run package` makes `extension/weave-<version>.zip`, the
  production build without `key` (checked: manifest at the root, no key, no
  dev harness). The manifest description is now the store summary.
- **Listing:** `extension/store/LISTING.md` has the name, summary,
  description, category, single-purpose statement, permission justifications,
  data-use answers (matched to `/privacy`), and the steps before and after
  submitting.
- **Images:** three 1280×800 screenshots and the 440×280 promo tile in
  `extension/store/`, rendered by `scripts/screenshots.mjs` from
  `dev/screenshot.html`, which stages the real popup (the harness, with a
  fictional Alex Rivera at Acme Corp) beside a mock job site; the fill shot is
  the real filler filling the mock form (the harness's new `?target=parent`
  runs page scripts in the embedding page, as Chrome runs them in the tab).
- **Web app:** Settings → Extension shows **Add to Chrome** once
  `CHROME_WEB_STORE_URL` is set, for Chrome and the browsers that install from
  its store; Firefox, Safari and phones get a note instead
  (`installTarget` in `src/lib/ext/browser-label.ts`, unit-tested).
- **Unchanged until the store assigns the ID:** `WEAVE_EXTENSION_IDS` in
  Vercel takes it, so one-click connect accepts the store build.

---

## Appendix A — What the browser will not let you do

- **You cannot set an `<input type="file">` to an arbitrary file to fake a user
  selection.** `input.value` is locked for security. The user-initiated drag
  (2.4) is the robust path; auto-attach via `input.files` works only on plain
  inputs and breaks on custom/React/SDK uploaders.
- **You cannot drag from the extension popup into a page.** The draggable element
  must be injected into the page by a content script.
- **You cannot auto-submit safely across sites, and should not.** Custom submit
  flows, anti-bot checks, and the user's own final say all argue against it — and
  it violates the app's action boundary.
- **Credentials, payment, and CAPTCHAs are off-limits** for the extension to fill
  or solve, by policy, the same as in the app.

## Appendix B — Decisions (resolved by a code pass) and what is still open

Resolved after reading the current code — baked into Phases 1–2 above:
- **Capture provenance:** add `'extension'` to the `job_source_type` enum;
  `source_name` carries the host (Step 1.2). Reuse `upsertJobs` → the `ingest_jobs`
  RPC; SELECT by fingerprint for the id (Step 1.4).
- **Tailor reuse:** `tailorResume(jobId, mode)` resolves the user from the
  session, so refactor a `tailorResumeForUser(supabase, userId, jobId, mode)`
  core the route can call (Step 2.2). It returns `TailorContent` only — no file.
- **Rendering:** no server renderer exists; DOCX is a client-only builder in
  `TailorClient.tsx`, no PDF. Extract a shared `buildResumeDocx` and add a
  `pdf-lib` `buildResumePdf` (Step 2.3). **New dependency: `pdf-lib`.**
- **Pro plan:** there is no per-user plan today (`ACTIVE_PLAN = 'beta'`, hardcoded).
  Add `profiles.plan` + a `planForUser` lookup and a `pro`/`lifetime` plan in
  `limits.ts` (Step 2.1). Beta's coach numbers must stay identical.
- **Autofill source:** `profiles` has no phone/links, so an `application_profile`
  store is required (Step 3.1), not optional.

Still open, to decide before or during the build:
1. **PDF layout fidelity** — how close the `pdf-lib` résumé should look to the
   DOCX (a plain one-column layout is enough for v1; ATS parsers care about text,
   not design).
2. **Pro/lifetime allowance** — is tailoring unmetered for Pro, or capped like the
   coach? And how a plan gets granted before Stripe exists (admin toggle vs. a
   simple redemption code).
3. **Which ATSes get first-class overrides** — pick the two or three that carry
   most of your users' applications before writing per-site extraction/autofill.
4. **Where scoring runs for capture** — the targeted single-job path (Step 1.4) vs.
   letting `scoreNewJobsForUser` sweep; the targeted path is recommended for
   latency.
