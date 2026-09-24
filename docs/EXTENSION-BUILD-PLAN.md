# Weave browser extension — phased build plan

The extension is a **new client-side ingestion and application surface** for
Weave. It does at the point of the job what the app does after it: capture the
role you are looking at, tailor a résumé to it, record it to your tracker, and
help you fill the application — without leaving the job site.

The spine is always the same and reuses the webapp:

```
job page  →  extension (content script + popup)  →  Weave API route  →  existing pipeline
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
- `host_permissions` for the Weave domain means the extension's fetches are not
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
  the Weave domain, never `<all_urls>`. `activeTab` for the capture button.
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
`extension/lib/api.ts` (typed fetch to the Weave API with the bearer token),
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
deploying Weave, not by shipping an extension update through store review.

### Step 1.2 — Add an `extension` job source (migration) ✅
**Built.** Migration `20260924000100_extension_job_source` adds `'extension'` to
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

### Step 1.4 — The capture endpoint (feed)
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
   Weave already has;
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
capturing a posting Weave already ingested (e.g. a USAJOBS job) reuses the
ingested row instead of inserting a duplicate.

### Step 1.5 — Record to the tracker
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

### Step 1.6 — Popup result
Show the match score, the chosen stage, and an "Open in Weave →" deep link
(`/feed?job=<id>` or `/tracker`).
**Acceptance.** One click captures, scores, optionally tracks, and links back.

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

### Step 2.1 — Per-user plans (prerequisite)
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

### Step 2.2 — Refactor the tailor to accept an explicit user
**Goal.** Make the tailor callable from a token-authed route without a cookie.
**Files.** In `src/app/studio/resume/actions.ts`, extract the core into
`tailorResumeForUser(supabase, userId, jobId, mode): Promise<TailorResult |
TailorError>` (the current logic, with `userId` and the client passed in). The
existing `'use server' tailorResume(jobId, mode)` becomes a thin wrapper that
resolves the user and calls the core.
**Acceptance.** The web résumé builder is unchanged; the core is callable with an
explicit `userId` + a service client.

### Step 2.3 — Shared résumé renderers (DOCX extracted, PDF new)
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

### Step 2.4 — The tailor endpoint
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

### Step 2.5 — Format selector in the popup
**Goal.** The user chooses the format before generating.
A **segmented `PDF | DOCX` toggle** — the clearest control for two named formats,
and it scales if a third (plain text) is added; a slider reads worse for discrete
options (recommend the toggle, your call). The value is sent as `format` and
remembered in `chrome.storage` as the default.
**Acceptance.** Flipping the toggle and generating produces the matching file
type; the choice persists.

### Step 2.6 — Drag the résumé into the site's uploader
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

---

## Phase 3 — Autofill the application

Autofill is the most maintenance-heavy feature and the one most bounded by the
site. Treat it as assistive, never autonomous.

### Step 3.1 — The application profile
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

### Step 3.2 — Fill the form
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

---

## Phase 4 — Hardening and distribution

### Step 4.1 — Limits, errors, and observability
Rate-limit per token; keep the `claimLlmCalls` spend backstop on capture and
tailor; return friendly errors the popup can show; log with a request id for
support.

### Step 4.2 — Permissions review and privacy policy
Scope `host_permissions` to the job domains actually supported plus Weave.
Publish a privacy policy (what the extension reads and sends). These drive store
approval and user trust.

### Step 4.3 — Store submission
Chrome Web Store first (Chromium covers Chrome/Edge/Brave/Opera; one-time $5 dev
fee, review a few days). Firefox next (AMO, free, minor manifest tweaks). Safari
last and only if wanted — it needs an Apple Developer account ($99/yr) and Xcode
packaging, materially more work.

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
