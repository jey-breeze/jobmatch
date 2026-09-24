-- Private bucket for uploaded resumes, 10MB cap, PDF/DOCX only.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'resumes', 'resumes', false, 10485760,
  array[
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/msword'
  ]
) on conflict (id) do nothing;

-- Objects live at `<user_id>/<filename>`; the first path segment is the tenant key.
create policy "own resume objects read" on storage.objects
  for select to authenticated
  using (bucket_id = 'resumes' and (select auth.uid())::text = (storage.foldername(name))[1]);

create policy "own resume objects insert" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'resumes' and (select auth.uid())::text = (storage.foldername(name))[1]);

create policy "own resume objects update" on storage.objects
  for update to authenticated
  using (bucket_id = 'resumes' and (select auth.uid())::text = (storage.foldername(name))[1]);

create policy "own resume objects delete" on storage.objects
  for delete to authenticated
  using (bucket_id = 'resumes' and (select auth.uid())::text = (storage.foldername(name))[1]);
