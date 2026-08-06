-- The original seed pointed at a Lever board (netflix) that returns 404 —
-- verified live 2026-08-01. Replaced with boards confirmed to respond 200.
-- ATS board slugs come and go; re-check these if new accounts report errors.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, email) values (new.id, new.email)
    on conflict (id) do nothing;
  insert into public.scoring_weights (user_id) values (new.id)
    on conflict (user_id) do nothing;
  insert into public.job_sources (user_id, name, type, config) values
    (new.id, 'Remotive',            'remotive',   '{"query": ""}'::jsonb),
    (new.id, 'RemoteOK',            'remoteok',   '{}'::jsonb),
    (new.id, 'Vercel (Greenhouse)', 'greenhouse', '{"board_token": "vercel"}'::jsonb),
    (new.id, 'Palantir (Lever)',    'lever',      '{"company": "palantir"}'::jsonb),
    (new.id, 'Ramp (Ashby)',        'ashby',      '{"board_name": "ramp", "company_name": "Ramp"}'::jsonb);
  return new;
end;
$$;
