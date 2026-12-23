-- Run manually only after the staged client is live and rollback is prepared.
begin;
create policy property_media_trusted_insert on public.property_media as restrictive
for insert to anon, authenticated with check (media_type <> 'image');
create policy property_media_trusted_update on public.property_media as restrictive
for update to anon, authenticated using (media_type <> 'image') with check (media_type <> 'image');
create policy property_objects_trusted_insert on storage.objects as restrictive
for insert to anon, authenticated with check (bucket_id <> 'property-media');
create policy property_objects_trusted_update on storage.objects as restrictive
for update to anon, authenticated using (bucket_id <> 'property-media') with check (bucket_id <> 'property-media');
commit;
