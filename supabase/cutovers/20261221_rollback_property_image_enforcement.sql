-- Restore legacy writes before reverting the application to the multipart-only version.
begin;
drop policy if exists property_media_trusted_insert on public.property_media;
drop policy if exists property_media_trusted_update on public.property_media;
drop policy if exists property_objects_trusted_insert on storage.objects;
drop policy if exists property_objects_trusted_update on storage.objects;
commit;
