-- Schema fingerprint for the rebuild test (docs/MIGRATIONS.md).
--
-- Run it on live and on a fresh branch built from the migrations, then compare
-- the two outputs. Each row is one kind of object grouped by table (or
-- function name) with a count and a short hash, so a mismatch points straight
-- at where to look. Read-only.
--
-- Expected differences on a branch: the pg_net extension (Supabase adds it to
-- every new branch) and the order of entries in a function's grant list.
with objs(kind, grp, name, detail) as (
  select 'col', c.table_name, c.column_name,
         c.data_type||'|'||coalesce(c.udt_name,'')||'|'||c.is_nullable||'|'||coalesce(c.column_default,'')||'|'||coalesce(c.generation_expression,'')
    from information_schema.columns c where c.table_schema in ('public','private')
  union all
  select 'con', t.relname, co.conname, pg_get_constraintdef(co.oid)
    from pg_constraint co join pg_class t on t.oid=co.conrelid join pg_namespace n on n.oid=t.relnamespace
   where n.nspname in ('public','private')
  union all
  select 'idx', tablename, indexname, indexdef from pg_indexes where schemaname in ('public','private')
  union all
  select 'fn', p.proname, pg_get_function_identity_arguments(p.oid),
         md5(pg_get_functiondef(p.oid))||'|'||coalesce(array_to_string(p.proacl,','),'default')
    from pg_proc p join pg_namespace n on n.oid=p.pronamespace
   where n.nspname in ('public','private') and p.prokind in ('f','p')
     and not exists (select 1 from pg_depend d where d.objid=p.oid and d.deptype='e')
  union all
  select 'view', viewname, '', md5(definition) from pg_views where schemaname in ('public','private')
  union all
  select 'rel', c.relname, '',
         c.relkind::text||'|rls='||c.relrowsecurity||'|force='||c.relforcerowsecurity||'|opts='||coalesce(array_to_string(c.reloptions,','),'')||'|acl='||coalesce(array_to_string(c.relacl,','),'default')
    from pg_class c join pg_namespace n on n.oid=c.relnamespace
   where n.nspname in ('public','private') and c.relkind in ('r','v','m','p','S')
  union all
  select 'trg', c.relname, tg.tgname, pg_get_triggerdef(tg.oid)||'|'||tg.tgenabled::text
    from pg_trigger tg join pg_class c on c.oid=tg.tgrelid join pg_namespace n on n.oid=c.relnamespace
   where not tg.tgisinternal and (n.nspname in ('public','private') or (n.nspname='auth' and tg.tgname not like 'RI_%'))
  union all
  select 'pol', schemaname||'.'||tablename, policyname,
         permissive||'|'||array_to_string(roles,',')||'|'||cmd||'|'||coalesce(qual,'')||'|'||coalesce(with_check,'')
    from pg_policies where schemaname in ('public','private','storage')
  union all
  select 'enum', t.typname, '', string_agg(e.enumlabel, ',' order by e.enumsortorder)
    from pg_type t join pg_enum e on e.enumtypid=t.oid join pg_namespace n on n.oid=t.typnamespace
   where n.nspname in ('public','private') group by t.typname
  union all
  select 'ext', extname, '', extversion from pg_extension
  union all
  select 'schema', nspname, '', coalesce(array_to_string(nspacl,','),'default') from pg_namespace where nspname in ('public','private')
  union all
  select 'bucket', id, '', public::text||'|'||coalesce(file_size_limit::text,'')||'|'||coalesce(array_to_string(allowed_mime_types,','),'') from storage.buckets
)
select kind, grp, count(*) as n, left(md5(string_agg(name||'='||detail, ',' order by name)), 8) as hash
  from objs
 group by kind, grp
 order by kind, grp;
