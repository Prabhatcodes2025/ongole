-- Apply before deploying the staged upload client. Existing write policies stay active.
begin;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('property-upload-staging','property-upload-staging',false,15728640,array['application/octet-stream'])
on conflict (id) do nothing;

create table public.property_upload_tickets (
  id uuid primary key default gen_random_uuid(),
  actor uuid not null,
  property_id uuid not null,
  pg_context boolean not null default false,
  original_name text not null check (length(original_name) between 1 and 255),
  source_bytes bigint not null check (source_bytes between 1 and 15728640),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '15 minutes'),
  attempt uuid,
  leased_until timestamptz,
  completed boolean not null default false
);
create index property_upload_tickets_expiry_idx on public.property_upload_tickets(expires_at);
create index property_upload_tickets_actor_idx on public.property_upload_tickets(actor, created_at);
alter table public.property_upload_tickets enable row level security;
revoke all on public.property_upload_tickets from public, anon, authenticated;
grant select, insert, update, delete on public.property_upload_tickets to service_role;

create function public.can_upload_staged_property_photo(object_name text)
returns boolean language sql stable security definer set search_path=public,pg_temp as $$
  select exists (
    select 1 from public.property_upload_tickets t
    where t.actor=auth.uid() and t.expires_at>now() and t.attempt is null
      and not t.completed and object_name=t.actor::text || '/' || t.id::text
  )
$$;
revoke all on function public.can_upload_staged_property_photo(text) from public,anon;
grant execute on function public.can_upload_staged_property_photo(text) to authenticated;

create policy property_staging_ticket_insert on storage.objects for insert to authenticated
with check (bucket_id='property-upload-staging' and public.can_upload_staged_property_photo(name));
create policy property_staging_private_read on storage.objects as restrictive for select to anon,authenticated
using (bucket_id<>'property-upload-staging');
create policy property_staging_no_replace on storage.objects as restrictive for update to anon,authenticated
using (bucket_id<>'property-upload-staging') with check (bucket_id<>'property-upload-staging');
create policy property_staging_no_client_delete on storage.objects as restrictive for delete to anon,authenticated
using (bucket_id<>'property-upload-staging');

create function public.issue_property_upload_ticket(
  p_actor uuid, p_property uuid, p_pg boolean, p_name text, p_bytes bigint
) returns uuid language plpgsql set search_path=public,pg_temp as $$
declare ticket_id uuid;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_actor::text,0));
  if (select count(*) from public.property_upload_tickets where actor=p_actor and created_at>now()-interval '1 hour')>=24 then
    raise exception 'photo_ticket_limit';
  end if;
  insert into public.property_upload_tickets(actor,property_id,pg_context,original_name,source_bytes)
  values (p_actor,p_property,p_pg,p_name,p_bytes) returning id into ticket_id;
  return ticket_id;
end
$$;
revoke all on function public.issue_property_upload_ticket(uuid,uuid,boolean,text,bigint) from public,anon,authenticated;
grant execute on function public.issue_property_upload_ticket(uuid,uuid,boolean,text,bigint) to service_role;

create function public.finish_property_upload_ticket(
  p_ticket uuid, p_attempt uuid, p_media jsonb
) returns void language plpgsql security invoker set search_path=public,pg_temp as $$
declare
  ticket public.property_upload_tickets;
  listing public.properties;
  cover boolean;
  position integer;
begin
  select * into ticket from public.property_upload_tickets where id=p_ticket for update;
  if not found or ticket.completed or ticket.attempt is distinct from p_attempt or ticket.leased_until <= now() then
    raise exception 'photo_ticket_unavailable';
  end if;
  select * into listing from public.properties where id=ticket.property_id for update;
  if not found or listing.deleted_at is not null then raise exception 'photo_listing_unavailable'; end if;
  if not exists (
    select 1 from public.profiles profile where profile.id=ticket.actor and profile.status='active'
    and (
      (listing.owner_id=ticket.actor and listing.status in ('draft','changes_requested'))
      or exists (
        select 1 from public.user_roles ur
        join public.role_permissions rp on rp.role_id=ur.role_id
        join public.permissions permission on permission.id=rp.permission_id
        where ur.user_id=ticket.actor and (permission.code='properties.manage'
          or (permission.code='pg.manage' and ticket.pg_context and exists (
            select 1 from public.pg_listings pg where pg.property_id=listing.id
          )))
      )
    )
  ) then raise exception 'photo_listing_unavailable'; end if;

  if (select count(*) from public.property_media where property_id=listing.id and media_type='image')>=6 then
    raise exception 'photo_listing_limit';
  end if;
  select not coalesce(bool_or(is_cover),false), coalesce(max(sort_order)+1,0)
  into cover,position from public.property_media where property_id=listing.id and media_type='image';
  insert into public.property_media(id,property_id,storage_path,media_type,original_filename,mime_type,byte_size,width,height,
    processing_status,is_cover,sort_order,variants)
  values (ticket.id,listing.id,p_media->>'storage_path','image',ticket.original_name,'image/webp',
    (p_media->>'byte_size')::bigint,(p_media->>'width')::integer,(p_media->>'height')::integer,
    'ready',cover,position,p_media->'variants');
  update public.property_upload_tickets set completed=true where id=p_ticket;
end
$$;
revoke all on function public.finish_property_upload_ticket(uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.finish_property_upload_ticket(uuid,uuid,jsonb) to service_role;
commit;
