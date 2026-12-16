begin;

-- Keep the original JSON for owner/staff editors. Public catalogue queries
-- can filter and display the same listing fields without the contact object.
alter table public.properties add column if not exists public_details jsonb
  generated always as (details - 'contact') stored;
grant select (public_details) on public.properties to anon, authenticated;
revoke select (details) on public.properties from anon;
create index if not exists properties_public_details_gin_idx
  on public.properties using gin (public_details);

-- Authenticated editors have a table-level SELECT grant. Limit access to
-- rows containing private details to the owner and property staff. Other
-- published rows keep the existing policy, including PG backing records.
drop policy if exists properties_private_details_read on public.properties;
create policy properties_private_details_read on public.properties
  as restrictive for select to authenticated
  using (
    not (details ? 'contact')
    or owner_id = (select auth.uid())
    or (select public.has_permission('properties.read'))
    or (select public.has_permission('properties.manage'))
  );

-- Keep the existing publication, visibility and entitlement decisions
-- inside get_property_contact, which reads the listing owner's profile.
commit;
