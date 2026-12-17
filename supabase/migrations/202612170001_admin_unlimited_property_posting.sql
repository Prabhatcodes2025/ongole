-- Permission-based administrator posting exemption and on-behalf-of-owner workflow.
-- Forward-only, data-preserving, and compatible with the existing properties.manage RBAC permission.
begin;

create or replace function public.consume_property_posting_permission(target_property uuid)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare property_owner uuid; used_count integer; grant_count integer; privileged boolean; pg_workflow boolean;
begin
  if auth.uid() is null then raise exception 'authentication_required'; end if;
  select owner_id into property_owner from public.properties where id=target_property for update;
  if property_owner is null then raise exception 'property_not_found'; end if;
  select exists(select 1 from public.pg_listings pg where pg.property_id=target_property) into pg_workflow;
  privileged:=public.has_permission('properties.manage') or (pg_workflow and public.has_permission('pg.manage'));
  if privileged then
    insert into public.audit_logs(actor_id,action,entity_type,entity_reference,new_values)
    values(auth.uid(),'property.privileged_posting_bypass','property',target_property::text,
      jsonb_build_object('reason','authorized_administrator','owner_id',property_owner));
    return;
  end if;
  if property_owner<>auth.uid() then raise exception 'not_authorized'; end if;
  if exists(select 1 from public.property_posting_uses where property_id=target_property) then return; end if;
  perform 1 from public.profiles where id=auth.uid() for update;
  select count(*) into used_count from public.property_posting_uses where user_id=auth.uid();
  select count(*) into grant_count from public.property_posting_grants where user_id=auth.uid();
  if used_count>=1+grant_count then raise exception 'PROPERTY_POSTING_LIMIT_REACHED'; end if;
  insert into public.property_posting_uses(property_id,user_id) values(target_property,auth.uid());
end $$;

create or replace function public.flag_possible_owner_duplicate(target_property uuid)
returns boolean language plpgsql security definer set search_path=public,pg_temp as $$
declare candidate public.properties; duplicate_found boolean; privileged boolean;
begin
  select * into candidate from public.properties where id=target_property;
  if not found then raise exception 'property_not_found'; end if;
  privileged:=public.has_permission('properties.manage') or
    (public.has_permission('pg.manage') and exists(select 1 from public.pg_listings pg where pg.property_id=target_property));
  if candidate.owner_id<>auth.uid() and not privileged then raise exception 'not_authorized'; end if;
  select exists(select 1 from public.properties other
    where other.id<>candidate.id and other.owner_id=candidate.owner_id and other.deleted_at is null
      and other.status in ('pending_review','approved','published','expired')
      and lower(trim(other.locality_text))=lower(trim(candidate.locality_text))
      and other.category_id is not distinct from candidate.category_id
      and other.property_type_id is not distinct from candidate.property_type_id) into duplicate_found;
  update public.properties set details=jsonb_set(details,'{possible_duplicate}',to_jsonb(duplicate_found),true) where id=target_property;
  return duplicate_found;
end $$;

create or replace function public.submit_property_for_review(target_property uuid)
returns public.properties language plpgsql security definer set search_path=public,pg_temp as $$
declare current_property public.properties; old_status public.property_status; privileged boolean;
begin
  if auth.uid() is null then raise exception 'authentication_required'; end if;
  privileged:=public.has_permission('properties.manage');
  select * into current_property from public.properties where id=target_property for update;
  if not found then raise exception 'property_not_found'; end if;
  if current_property.owner_id<>auth.uid() and not privileged then raise exception 'not_authorized'; end if;
  if current_property.status not in ('draft','changes_requested') then raise exception 'invalid_transition'; end if;
  if char_length(current_property.description) not between 20 and 250 or current_property.price_inr is null or current_property.area_value is null then raise exception 'property_incomplete'; end if;
  perform public.consume_property_posting_permission(target_property);
  perform public.flag_possible_owner_duplicate(target_property);
  old_status:=current_property.status;
  update public.properties set status='pending_review',submitted_at=now() where id=target_property returning * into current_property;
  insert into public.property_status_history(property_id,from_status,to_status,changed_by,reason)
  values(target_property,old_status,'pending_review',auth.uid(),case when privileged then 'Submitted by authorized administrator' else null end);
  return current_property;
end $$;

create or replace function public.submit_pg_for_review(target_pg uuid)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare pg_record public.pg_listings; property_record public.properties; room_count integer; privileged boolean;
begin
  if auth.uid() is null then raise exception 'authentication_required'; end if;
  privileged:=public.has_permission('properties.manage') or public.has_permission('pg.manage');
  select pg.* into pg_record from public.pg_listings pg join public.properties p on p.id=pg.property_id
    where pg.id=target_pg and (p.owner_id=auth.uid() or privileged) for update of pg;
  if not found then raise exception 'not_authorized'; end if;
  select * into strict property_record from public.properties where id=pg_record.property_id for update;
  if property_record.status not in ('draft','changes_requested') then raise exception 'invalid_transition'; end if;
  select count(*) into room_count from public.pg_room_types where pg_listing_id=target_pg;
  if char_length(property_record.description) not between 20 and 250 or char_length(pg_record.address_line)<5 or room_count=0 then raise exception 'pg_incomplete'; end if;
  perform public.consume_property_posting_permission(property_record.id);
  perform public.flag_possible_owner_duplicate(property_record.id);
  update public.properties set status='pending_review',submitted_at=now() where id=property_record.id;
  insert into public.property_status_history(property_id,from_status,to_status,changed_by,reason)
  values(property_record.id,property_record.status,'pending_review',auth.uid(),case when privileged then 'PG submitted by authorized administrator' else 'PG submitted for review' end);
  return jsonb_build_object('id',target_pg,'property_id',property_record.id,'status','pending_review');
end $$;

revoke all on function public.consume_property_posting_permission(uuid) from public,anon;
revoke all on function public.flag_possible_owner_duplicate(uuid) from public,anon;
revoke all on function public.submit_property_for_review(uuid) from public,anon;
revoke all on function public.submit_pg_for_review(uuid) from public,anon;
grant execute on function public.submit_property_for_review(uuid) to authenticated;
grant execute on function public.submit_pg_for_review(uuid) to authenticated;

commit;

-- Rollback: re-apply the four function definitions from
-- 202610140001_launch_admin_rbac_analytics.sql and
-- 202609110001_latest_posting_validation.sql. No table data is changed here.
