-- Things the builder writes: tailored résumés and cover letters.
--
-- Deliberately NOT rows in `resumes`. That table is the parse input — what we
-- read to learn who someone is. A tailored résumé is the opposite: an output,
-- written to emphasise whatever one employer wants. If the two shared a table,
-- the parse path would eventually read a generated document and the candidate
-- profile would drift toward the spin of whichever version was written last,
-- moving every match score with it. Separate tables make that impossible
-- rather than merely forbidden — the parse path never looks here.
create table public.documents (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid not null references auth.users(id) on delete cascade,

  -- The role this was written for. Always set for a cover letter; optional for
  -- a résumé, since a general build with no target is a reasonable thing to
  -- keep. Set null rather than deleted when a posting is pruned: the document
  -- is the user's work and outlives our copy of the job.
  job_id            uuid references public.jobs(id) on delete set null,

  -- Which source résumé it was built from. Provenance, and it keeps the
  -- direction of derivation explicit: a document comes FROM a résumé and never
  -- becomes one.
  source_resume_id  uuid references public.resumes(id) on delete set null,

  kind              text not null check (kind in ('resume', 'cover_letter')),
  status            text not null default 'draft' check (status in ('draft', 'final')),

  /** User-facing name, e.g. "Senior FP&A — Acme". */
  title             text not null default '',

  -- Structured, not a blob. The builder edits sections and re-targets a
  -- document at another role; a flat string would mean parsing our own output
  -- back into parts to do either. A cover letter starts as {"body": "..."} and
  -- can grow structure without a migration.
  content           jsonb not null default '{}'::jsonb,

  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),

  -- A cover letter with no role is not a cover letter.
  constraint documents_letter_needs_job
    check (kind <> 'cover_letter' or job_id is not null),
  -- Real documents are a few KB; a résumé around 8KB. This is a ceiling
  -- against abuse, not a working limit, on a database with ~100MB spare.
  constraint documents_content_bounded
    check (pg_column_size(content) <= 65536)
);

comment on table public.documents is
  'Builder output: tailored resumes and cover letters. Never a parse input - see resumes for that. The parse path must never read this table.';

-- The library list.
create index documents_user_updated_idx on public.documents (user_id, updated_at desc);
-- "Documents for this role", on the tracker card and the decision card.
create index documents_user_job_idx on public.documents (user_id, job_id) where job_id is not null;

alter table public.documents enable row level security;

-- Unlike events and decisions, these are the user's own editable work: full
-- CRUD on their own rows, nothing on anyone else's.
create policy "own documents" on public.documents
  for all to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- updated_at drives the library ordering, so it cannot be left to callers.
create or replace function public.documents_touch_updated_at()
returns trigger
language plpgsql
set search_path to ''
as $function$
begin
  new.updated_at := clock_timestamp();
  return new;
end;
$function$;

create trigger documents_set_updated_at
  before update on public.documents
  for each row execute function public.documents_touch_updated_at();
