# Database migrations

`supabase/migrations/` holds every change to the database schema, in order, as
it actually ran on live. A new database built from these files matches live.
The rebuild test below proved that on 2026-09-24.

## The rules

1. **Change live only through a migration.** Run it with the Supabase MCP
   `apply_migration`, never as a bare `execute_sql`. A change run by hand is
   invisible to the history, and a database rebuilt without it silently
   differs. On 2026-09-24, six hand-run changes had to be recovered this way.
2. **Name the file after the version live recorded.** `apply_migration` stamps
   its own version (the time it ran), so after applying, read it back and
   name the file `<version>_<name>.sql` to match:

   ```sql
   select version, name from supabase_migrations.schema_migrations
    order by version desc limit 1;
   ```

   When the two match, the Supabase CLI sees repo and live in sync.
3. **The file holds exactly what ran.** Comments are welcome. If you change the
   SQL after it ran, the file lies. Fix forward with a new migration instead.
4. **Grant explicitly, and revoke from `anon` explicitly.** The live project
   still uses Supabase's old default privileges: every new table and function
   in `public` is granted to `anon`, `authenticated` and `service_role`
   automatically. A project created today grants nothing. So:
   - Grant every new table, view and function to the roles that use it. Don't
     rely on the default; a rebuilt project doesn't have it.
   - For a service-role-only function, write
     `revoke all on function ... from public, anon, authenticated;`.
     Revoking from `public` alone leaves the automatic `anon` and
     `authenticated` grants in place. That exposed three `SECURITY DEFINER`
     functions to anyone with the public key: `claim_entitlement`,
     `delete_expired_events` and `reconcile_open_jobs_batch`.

## Rebuild test

This checks that the migrations still rebuild live. Run it after anything
unusual, or every so often.

1. Create a Supabase branch. It costs about $0.013 an hour and replays the
   recorded history into an empty database.
2. Run `supabase/checks/schema-fingerprint.sql` on live and on the branch, and
   compare the outputs. The only expected differences are `pg_net` (Supabase
   adds it to every branch) and the order of entries in a function's grant
   list.
3. For a difference, find the migration that should have made it. If live
   was changed by hand, write a migration that restates the change, apply it
   to the branch, rerun the check, then apply it to live.
4. Delete the branch.
