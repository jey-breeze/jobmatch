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

`CLAUDE.md`, and these existing pieces the plan reuses — confirm their exact
interfaces at build time rather than assuming:

- `src/lib/ingestion/normalize.ts` — normalization and the job fingerprint (the
  dedup key). Capture must reuse this fingerprint so a captured job merges with
  the same job if ingestion already has it.
- `src/lib/matching/score.ts` — scoring a (user, job) into a `job_matches` row.
- `src/app/api/cron/ingest/route.ts` — the header-authenticated route + service
  client pattern.
- `src/app/studio/resume/actions.ts` and `src/lib/documents/brief.ts` — the
  résumé tailor the Pro feature reuses (the friend's domain; do not fork it,
  call it).
- `src/lib/entitlements/limits.ts` — plans and caps; the Pro tier is a new plan
  key here, never a rewrite.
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

### Step 1.1 — Read the job off the page
**Goal.** The content script hands the popup `{ url, title, text }`.
**Files.** `extension/content/extract.ts`, popup wiring.
Generic extraction: main/article `innerText`, capped (~50 KB). Known-ATS
overrides can target the JD container for cleaner text; generic is the default.
**Acceptance.** On three different job sites, the popup shows a sensible title
and a non-empty JD excerpt.

### Step 1.2 — The capture endpoint
**Goal.** Turn a captured page into a scored job the feed shows.
**Files.** `src/app/api/ext/capture/route.ts`; a small "page → job" adapter under
`src/lib/ingestion/` (LLM structured-extract of `{title, company, location,
description}` via `structured()`, with a cheap fallback of document title + host).
**Pipeline:** validate token → `claimLlmCalls` → extract fields → reuse
`normalize.ts` to fingerprint → look up `jobs` by fingerprint (dedup vs the global
index) → reuse existing row or **service-role insert** a new `jobs` row with a
`capture` provenance marker → `score.ts` → upsert `job_matches` (status
`pending`).
**Returns.** `{ ok, jobId, score, alreadyExisted }`.
**Acceptance.** Capturing a real posting creates (or reuses) a `jobs` row and a
pending `job_matches` row; the job appears in the feed with a score; a second
capture of the same URL reuses the row.

### Step 1.3 — Record to the tracker
**Goal.** From the popup, add the captured job to the tracker at a chosen stage.
**Files.** extend `capture/route.ts` (or a sibling `POST /api/ext/track`) to
create an `applications` row for `{ job_id, stage }`; popup UI with a small stage
picker (Saved / Applied).
**Acceptance.** Choosing "Applied" in the popup creates an interview-pipeline
card on the tracker for that job; the readiness/Practice affordances built in the
coach's Step 10/18 apply to it automatically.

### Step 1.4 — Popup result
**Goal.** Close the loop visibly.
Show the match score, the chosen tracker stage, and an "Open in Weave →" deep
link (`/feed?job=<id>` or `/tracker`).
**Acceptance.** One click captures, scores, optionally tracks, and links back.

---

## Phase 2 — Tailored résumé for Pro/lifetime, with format choice and drag-to-upload

### Step 2.1 — The Pro plan
**Goal.** A real entitlement the server enforces.
**Files.** `src/lib/entitlements/limits.ts` (add a `pro` / `lifetime` plan with the
tailoring allowance); resolve a user's plan server-side.
**Acceptance.** A free user is refused tailoring by the endpoint; a Pro user is
allowed; the check is server-side, not in the extension.

### Step 2.2 — The tailor endpoint
**Goal.** JD + the user's active résumé → a tailored résumé file.
**Files.** `src/app/api/ext/tailor/route.ts`.
**Pipeline:** validate token → check Pro plan → `claimLlmCalls` → **call the
existing résumé tailor** (`studio/resume` action / its underlying lib — do not
reimplement) with the captured JD → apply the résumé fact-guard → render to the
requested format → return the bytes (`application/pdf` or the DOCX mime) plus a
suggested filename.
**Request carries `format`** (see 2.3).
**Acceptance.** For a Pro user, the endpoint returns a valid, openable PDF and a
valid DOCX for the same JD, both grounded in the user's real résumé.

### Step 2.3 — Format selector in the popup
**Goal.** The user chooses the output format before generating.
**Files.** popup UI.
A **segmented toggle** (`PDF | DOCX`) is the clearest control for two options and
scales if a third format (plain text) is ever added; a slider is possible but
reads worse for discrete named formats — recommend the toggle, your call. The
selected value is sent as `format` on the tailor request and remembered in
`chrome.storage` as the default for next time.
**Acceptance.** Flipping the toggle and generating produces the matching file
type; the choice persists across popups.

### Step 2.4 — Drag the résumé into the site's uploader
**Goal.** Get the generated file into the job site's own upload control.
**Files.** `extension/content/dropchip.ts`.
**Primary technique — user-initiated drag (most compatible):** the content script
injects a small draggable chip into the page ("⬇ Drag your tailored résumé");
on `dragstart` it attaches the generated `File` to the drag's `DataTransfer`. The
user drops it on the site's dropzone, which receives a genuine, user-initiated
drop with a real file. The chip must be **in the page** (content script), not in
the popup — you cannot drag from the popup into the page.
**Fallback — download + browse (always present):** a Download button hands over
the file; the user picks it with the site's normal file dialog. Ships on 100% of
sites and is the safety net when a dropzone is custom.
**Optional per-site enhancement:** for a tested `<input type="file">`, a content
script may set `input.files` from a `DataTransfer` and dispatch `change` to
auto-attach with no dragging. Do NOT rely on this generally — it breaks on
custom/React/SDK uploaders (see Appendix A).
**Acceptance.** On a site with a standard dropzone, dragging the chip attaches
the tailored file; on any site, the download fallback works.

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

## Appendix B — Open decisions to confirm at build time

1. **Extraction depth for capture** — LLM structured-extract (robust, costs a
   call) vs. cheap title+host with user edit. Recommend LLM with the cheap
   fallback.
2. **`jobs` provenance** — how a `capture`-sourced job is marked and whether it
   interacts with `job_sources`; confirm the exact `jobs` schema before the
   insert.
3. **Tailor reuse** — the precise interface of the existing résumé tailor so the
   endpoint calls it rather than duplicating it (the friend's domain).
4. **Pro plan shape** — which entitlement key gates tailoring, and whether
   lifetime and Pro differ in allowance.
5. **Which ATSes get first-class overrides** — pick the two or three that carry
   the most of your users' applications before writing per-site code.
