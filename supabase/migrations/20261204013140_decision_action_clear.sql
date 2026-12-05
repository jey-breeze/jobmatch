-- A person taking back an earlier save or apply ("Saved" clicked again,
-- "Remove from Applied"). decisions stays append-only: taking a decision back
-- is a new row, and the job_feed view reads it as undecided again. A separate
-- migration from the view change, because Postgres won't let a new enum value
-- be used in the transaction that adds it.
alter type public.decision_action add value if not exists 'clear';
