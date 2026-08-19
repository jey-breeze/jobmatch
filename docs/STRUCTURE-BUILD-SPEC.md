# Structure / IA Build Spec

Foundational information architecture for growing JobMatch from a feed-centric
app into a multi-section job-search workspace. Defines the navigation shell,
section boundaries, data-model additions, build order, and the decisions that
must be made before certain features are built.

This is the **structural** pass. Visual design (the reskin) is deliberately out
of scope and comes last — it cascades through the shared `src/components/ui`
primitives, so it covers every section built here for free.

---

## 1. Current state

**Routes today** (feed-centric):

```
/login /signup /auth/callback     auth
/onboarding                       first-run profile setup
/feed                             the whole app, effectively
/settings /settings/profile
/settings/resume /settings/learning
/admin/review                     agency-gate review (admin only)
```

There is no real cross-section navigation — the app is one destination (`/feed`)
plus settings. Adding a tracker, CRM, and document studio means the app needs a
**shell with navigation** for the first time. That shell is the core of this pass.

**Data today** (all `public`):

| Table | Role | Ownership |
|---|---|---|
| `profiles` | user preferences (target titles, seniority, etc.) | per-user |
| `jobs` | global deduped listings | **global, ingestion-only, no `user_id`** |
| `job_matches` | per-user score for a job | per-user |
| `job_feed` (view) | jobs + this user's match + derived status | per-user |
| `decisions` | **append-only** learning event log (approve/save/deny/applied) | per-user |
| `scoring_weights` | learned per-user model | per-user |
| `resumes` | uploaded resume + parsed signal | per-user |
| `job_sources` | ingestion sources (boards) | global + per-user |
| `companies` | discovered ATS companies (worker) | global |
| `agency_block_list` | agency gate | global |
| `llm_usage` | LLM call accounting | — |

---

## 2. Target navigation shell

Move from "one page" to a **persistent workspace shell**: a signed-in layout
that wraps every section with the same navigation and renders the active section
in the content area.

```mermaid
graph TD
  Shell["Signed-in app shell (nav + content)"]
  Shell --> Feed["Feed — discover & score jobs (EXISTS)"]
  Shell --> Tracker["Tracker — application pipeline (NEW)"]
  Shell --> Network["Network — contacts / CRM (NEW)"]
  Shell --> Docs["Documents — resume & cover studio (NEW)"]
  Shell --> Settings["Settings — profile / resume / learning (EXISTS)"]
  Ext["Browser extension (external client, LAST)"] -.posts external jobs.-> Feed
  Ext -.-> Tracker
```

**Recommended nav pattern: a persistent left sidebar.** Five+ primary sections is
too many for a top nav to hold comfortably, and a sidebar is the convention for
workspace-style apps (which is what this is becoming). Collapses to a bottom bar
or drawer on mobile.

**Implementation:** one shared layout (a `layout.tsx` over the signed-in route
group) holds the sidebar + auth/onboarding gating that currently lives inline in
`feed/page.tsx`. Each section is a route folder that plugs into it. This is the
only structural change that must land *before* any feature — everything else
plugs into it incrementally.

---

## 3. Sections

Each section: its route, where its data lives (relative to today's schema), the
server/client split, and what it depends on.

### 3.1 Feed — EXISTS
- **Route:** `/feed`
- **Data:** `job_feed` / `job_matches` / `jobs`. No structural change.
- **Note:** its inline auth + onboarding gate moves up into the shared shell.

### 3.2 Application Tracker — NEW (build first)
- **Route:** `/tracker`
- **Purpose:** pipeline view of applications — stages (applied → interviewing →
  offer → accepted/rejected), dates, notes, linked contacts.
- **Data — NEW `applications` table.** *Not* an extension of `decisions`:
  `decisions` is an append-only **learning** log with a fixed action enum; app
  pipeline stages are mutable UI state, not learning signal, and must not
  pollute the event log the matching engine trains on. Shape:
  `id, user_id, job_id (nullable — external jobs), stage (enum), applied_at,
  updated_at, notes, source`. Seed a row when an `applied` decision is recorded.
- **Relationship to the existing "Applied" tab:** the Feed's Applied tab is the
  thin version; the Tracker is the rich stage view. **Open decision:** does the
  Applied tab stay, link into the Tracker, or fold into it entirely?
- **Split:** server component loads the board; client components for
  drag-between-stages / inline edits.

### 3.3 Network / CRM — NEW
- **Route:** `/network`
- **Purpose:** track networking contacts and interactions, linkable to companies
  and applications.
- **Data — NEW `contacts` (`id, user_id, name, company, role, email, linkedin,
  notes`) and NEW `interactions` (`id, user_id, contact_id, type, occurred_at,
  notes`).** Optionally link `contacts.company` → existing `companies`, and
  contacts ↔ `applications`.
- **Split:** server list + client forms.

### 3.4 Documents — Resume & Cover Studio — NEW
- **Route:** `/documents`
- **Purpose:** generate resumes / cover letters **tailored to a matched job**
  (this is the B2C monetization hook from the strategy work — differentiated
  precisely because it uses the match signals, unlike a generic rewrite).
- **Data:** existing `resumes` (source/parsed) + **NEW `documents` table**
  (`id, user_id, job_id (nullable), kind (resume|cover), content, created_at`).
- **Guardrail:** generation is an LLM path — **must** check `isLlmEnabled()` and
  degrade gracefully (CLAUDE.md non-negotiable #4).
- **Depends on:** the deferred resume-matching work; sequence accordingly.

### 3.5 External jobs / Browser extension — NEW (build last)
- **Route:** browser extension (separate client) + an authenticated API route.
- **Purpose:** let the user add a job seen anywhere on the web into their app.
- **⚠ Architectural collision — must be decided before building.** `jobs` is
  global, written **only** by service-role ingestion, with **no `user_id`**
  (CLAUDE.md non-negotiable #2). A user injecting external jobs breaks that.
  - **Recommended: a separate `user_jobs` table**, `user_id`-scoped + RLS,
    scored into `job_matches` so external jobs still appear in Feed/Tracker with
    a match %. Keeps the global-`jobs` invariant intact.
  - **Rejected:** writing user rows into `jobs` — violates the invariant and
    contaminates the global dedup surface.
- **New surface:** an authenticated API route the extension posts to (API routes
  are allowed for webhooks/external clients, per CLAUDE.md conventions).

---

## 4. Data-model additions

```mermaid
erDiagram
  profiles ||--o{ applications : has
  profiles ||--o{ contacts : has
  profiles ||--o{ documents : has
  profiles ||--o{ user_jobs : has
  contacts ||--o{ interactions : has
  jobs ||--o{ applications : "referenced by (nullable)"
  jobs ||--o{ documents : "tailored to (nullable)"
  companies ||--o{ contacts : "works at (optional)"
```

New tables: **`applications`, `contacts`, `interactions`, `documents`,
`user_jobs`.** Every one is `user_id`-scoped with **RLS enforced server-side**
(non-negotiable #1). New domain types go in `src/lib/types.ts` (#5).

---

## 5. Invariants to preserve (do not break while building)

1. **Multi-tenant + RLS** on every new user-owned table — no exceptions.
2. **`jobs` stays global / ingestion-only.** External jobs → `user_jobs`.
3. **`decisions` stays append-only.** Tracker stages → `applications`.
4. **Every LLM path guarded** by `isLlmEnabled()` with a deterministic fallback.
5. **Server components fetch; client leaves interact.** New pages follow Next 16
   patterns (async `cookies()`/`params`, `proxy.ts` not `middleware.ts`).
6. **Types in `src/lib/types.ts`; mutations in per-section `actions.ts`.**

---

## 6. Build sequence

1. **App shell + navigation** — the structural foundation. Move Feed and its
   auth/onboarding gate into a shared signed-in layout with the sidebar. No new
   features yet; just the shell everything plugs into.
2. **Application Tracker** — closest to existing concepts (extends the applied
   flow), highest expected value, new `applications` table.
3. **Documents / Resume & Cover Studio** — ties to resume work + is the
   monetization hook. Sequence after the resume-matching work lands.
4. **Network / CRM** — net-new model, standalone.
5. **External jobs + browser extension** — needs the `user_jobs` decision
   resolved first; most involved (new client + API surface); last.
6. **Visual reskin** — last. Cascades through `ui` primitives across all of the
   above.

---

## 7. Open decisions (need your call before the relevant step)

| # | Decision | Recommendation |
|---|---|---|
| 1 | Nav pattern: left sidebar vs top nav | **Left sidebar** (workspace app, 5+ sections) |
| 2 | Tracker stages: new `applications` table vs extend `decisions` | **New table** (keep the learning log clean) |
| 3 | Applied tab: keep / link into Tracker / fold in | Fold into Tracker (revisit at step 2) |
| 4 | External jobs: `user_jobs` table vs into `jobs` | **`user_jobs`** (preserve the invariant) |
| 5 | Do external/user-added jobs get scored? | **Yes** — into `job_matches`, so they show a match % |

---

## 8. Application Tracker — v1 build plan (decided)

Settled after competitor research (Teal / Huntr / Simplify) and the mockup. The
field converges on one pipeline, so we adopt it rather than invent.

### Scope

**In v1:** 5-stage kanban `Saved → Applied → Interview → Offer → Closed`;
**auto-seeded** from the feed (no manual entry); the existing **match %** on every
card; a **next-action date** per active card (the one field research flags as the
difference between a passive log and a tool that changes behavior); board + table
views; funnel stats (applied→interview, interview→offer).

**Deferred:** manual / external-job entry (arrives with the browser extension →
`user_jobs`); contacts per application (arrives with the Network section);
interview *scheduling* as a feature (the next-action date is in v1; a calendar is
not).

### Data model — mirror, don't overload `decisions`

`decisions` is the append-only **learning** log with a fixed action enum; pipeline
stages are mutable app state and must not pollute it. So a dedicated
`applications` table is the single source of truth for the board:

```
application_stage enum: 'saved','applied','interview','offer','closed'
  -- declared in pipeline order ON PURPOSE: Postgres compares enums by
  -- declaration order, so `stage < 'applied'` gives advance-only seeding for free.

applications:
  id, user_id (FK auth.users, RLS-owned), job_id (FK jobs, nullable for the
  future external case), stage (default 'saved'), next_action_date,
  next_action_note, notes, created_at, updated_at (touch trigger).
  unique (user_id, job_id).
```

The board reads `applications` joined to `jobs` (title/company) and `job_matches`
(this user's score) — one source, clean drag = one `update stage`.

### Auto-seed (advance-only)

Extend `recordDecision` (feed/actions.ts): after the decision insert, if the
action is `save` or `applied`, upsert an `applications` row —

1. `upsert(..., { onConflict: 'user_id,job_id', ignoreDuplicates: true })` — create
   the card if absent.
2. `update stage = target where user_id/job_id and stage < target` — advance only.

So `save → ≥ saved`, `applied → ≥ applied`, and a re-save never downgrades an
Interview/Offer card. `approve`/`deny`/un-apply do **not** touch the tracker in v1
(a card, once created, is managed on the board). Seeding is best-effort: a seed
failure is logged, never failing the decision itself (the decision is the
primary effect; the card self-heals on the next save/apply).

### Build order

1. Migration: `application_stage` enum + `applications` table + RLS + touch trigger.
2. Types (`src/lib/types.ts`) + `db.ts` rows/enums; pure `stageForDecision` helper + test.
3. Auto-seed wiring in `recordDecision`.
4. `/tracker` route: `<AppShell active="tracker">` layout + board UI (columns, cards,
   stage-change control) + `tracker` added to `NavKey`/NavBar.

Stages beyond `Applied` are set by the user on the board; `Saved`/`Applied` mirror
the existing feed decisions.
