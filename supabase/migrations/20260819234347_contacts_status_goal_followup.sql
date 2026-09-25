-- Network contacts: follow-up date, status, and goal (the fields that make the
-- CRM active rather than a static address book). Status and goal are TEXT, not
-- enums: the UI offers preset picklists but also accepts free text, so the
-- column must hold arbitrary values.
alter table public.contacts
  add column follow_up_date date,
  add column status text,
  add column goal text;
