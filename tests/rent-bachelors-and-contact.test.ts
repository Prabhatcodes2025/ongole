import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {pathToFileURL} from "node:url";
import test from "node:test";
import {createElement} from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {PropertyPostingFields} from "../src/components/property-posting-fields";
import {fallbackPropertyCatalog} from "../src/config/property-catalog";
import {applicablePropertyDetails, storedPropertyDetailsValidation} from "../src/lib/properties/validation";
import {bachelorsAllowedLabel} from "../src/lib/properties/bachelors-allowed";

const rent = {transactionType:"rent", category:"residential", propertyType:"apartment-flat"};

test("rental form and stored details round trip Yes, No and unset", () => {
  for (const [choice, label] of [["yes","Yes"],["no","No"],["",""]]) {
    const {details} = applicablePropertyDetails({...rent,bachelorsAllowed:choice},"rent","apartment-flat");
    assert.equal(details.bachelors_allowed,choice || undefined);
    assert.equal(bachelorsAllowedLabel(details.bachelors_allowed),label);
    assert.equal(storedPropertyDetailsValidation(details,"rent").details.bachelors_allowed,choice || undefined);
    const html = renderToStaticMarkup(createElement(PropertyPostingFields, {
      catalog:fallbackPropertyCatalog,defaults:{...rent,bachelorsAllowed:details.bachelors_allowed},
    }));
    assert.match(html,/name="bachelorsAllowed"/);
    if (choice) assert.match(html,new RegExp(`value="${choice}" selected="">${label}`));
  }
  assert.equal(applicablePropertyDetails({...rent,bachelorsAllowed:"maybe"},"rent","apartment-flat").valid,false);
  for (const defaults of [{...rent,transactionType:"sale"},{...rent,category:"commercial",propertyType:"office"}]) {
    const html = renderToStaticMarkup(createElement(PropertyPostingFields,{catalog:fallbackPropertyCatalog,defaults}));
    assert.doesNotMatch(html,/name="bachelorsAllowed"/);
    assert.equal(applicablePropertyDetails({...defaults,bachelorsAllowed:"yes"},defaults.transactionType,defaults.propertyType).details.bachelors_allowed,undefined);
  }
});

const pgLite = process.env.PGLITE_MODULE;
const sql = (file: string) => readFile(new URL(`../supabase/migrations/${file}`,import.meta.url),"utf8");
function definition(source: string, name: string) {
  const start = source.indexOf(`create or replace function public.${name}(`);
  assert.notEqual(start,-1);
  return source.slice(start,source.indexOf("$$;",source.indexOf("as $$",start))+3);
}

test("isolated PostgreSQL rental lifecycle and public contact privacy", {skip: !pgLite}, async () => {
  const {PGlite} = await import(pathToFileURL(pgLite!).href);
  const db = new PGlite();
  const owner = "00000000-0000-0000-0000-000000000001";
  const admin = "00000000-0000-0000-0000-000000000002";
  const viewer = "00000000-0000-0000-0000-000000000003";
  const id = "00000000-0000-0000-0000-000000000004";
  const ownerPhone = "9876543210";
  try {
    await db.exec(`
      create role authenticated;
      create role anon;
      create schema auth;
      create function auth.uid() returns uuid language sql stable as $$
        select nullif(current_setting('test.uid',true),'')::uuid
      $$;
      grant usage on schema auth to authenticated, anon;
      create function public.has_permission(text) returns boolean language sql stable as $$
        select coalesce(auth.uid()='${admin}'::uuid and $1 in ('properties.read','properties.manage'), false)
      $$;
      create type property_status as enum ('draft','pending_review','approved','published','expired','rejected','changes_requested','archived','sold');
      create table properties(id uuid primary key, owner_id uuid, details jsonb not null, reference_no text, slug text unique,
        description text, price_inr numeric, area_value numeric, status property_status, contact_visibility text default 'company',
        is_premium boolean, submitted_at timestamptz, approved_at timestamptz, approved_by uuid, published_at timestamptz,
        expires_at timestamptz, deleted_at timestamptz);
      create table profiles(id uuid primary key, mobile text);
      create table subscriptions(user_id uuid, status text, starts_at timestamptz, ends_at timestamptz);
      create table pg_listings(property_id uuid);
      create table property_status_history(property_id uuid, from_status property_status, to_status property_status, changed_by uuid, reason text);
      create table audit_logs(actor_id uuid, action text, entity_type text, entity_reference text, old_values jsonb, new_values jsonb, outcome text);
      create function consume_property_posting_permission(uuid) returns void language sql as $$ select $$;
      create function flag_possible_owner_duplicate(uuid) returns void language sql as $$ select $$;
      alter table properties enable row level security;
      grant select(id, slug, status, deleted_at, details) on properties to anon;
      grant select, insert, update on properties to authenticated;
      create policy owner_write on properties for all to authenticated using(owner_id=auth.uid()) with check(owner_id=auth.uid());
      create policy staff_write on properties for all to authenticated using(has_permission('properties.manage')) with check(has_permission('properties.manage'));
      insert into profiles values ('${owner}','${ownerPhone}');
    `);
    const workflow = await sql("202609060002_property_posting_workflow.sql");
    await db.exec(definition(workflow,"review_property"));
    await db.exec(definition(workflow,"get_property_contact"));
    await db.exec(definition(await sql("202609110001_latest_posting_validation.sql"),"submit_property_for_review"));
    await db.exec(definition(await sql("202608100001_final_consolidated_operations.sql"),"admin_set_property_visibility"));
    await db.exec(workflow.match(/create policy properties_public_read[^;]+;/)![0]);
    const publicDetailsMigration = await sql("202612140001_protect_property_listing_contact.sql");
    await db.exec(publicDetailsMigration);
    await db.exec(publicDetailsMigration);

    const actAs = async (role: "anon" | "authenticated", user = "") =>
      db.exec(`set role ${role}; set test.uid='${user}';`);
    await actAs("authenticated", owner);
    const fields = (choice: string) => applicablePropertyDetails({...rent,bachelorsAllowed:choice,contactMobile:ownerPhone},"rent","apartment-flat").details;
    await db.query("insert into properties(id,owner_id,details,reference_no,description,price_inr,area_value,status) values($1,$2,$3,'QA','A spacious residential rental.',10000,1000,'draft')",[id,owner,fields("yes")]);
    await db.query("update properties set slug='residential-rental-qa' where id=$1", [id]);
    const lookupBySlug = async () => (await db.query("select id from properties where slug=$1 and status in ('published','expired') and deleted_at is null", ["residential-rental-qa"])).rows;
    await actAs("anon");
    assert.deepEqual(await lookupBySlug(), []);
    await actAs("authenticated", owner);
    await db.query("update properties set details=$2 where id=$1",[id,fields("no")]);
    const readChoice = async () => (await db.query("select public_details->>'bachelors_allowed' as choice from properties where id=$1",[id])).rows;
    assert.deepEqual(await readChoice(),[{choice:"no"}]);
    await db.query("select submit_property_for_review($1)",[id]);
    await actAs("authenticated",admin);
    await db.query("select admin_set_property_visibility($1,'public',false)",[id]);
    await db.query("select review_property($1,'approve')",[id]);
    await actAs("anon");
    const contact = async () => (await db.query("select phone from get_property_contact($1)",[id])).rows;
    assert.deepEqual(await contact(),[]);
    await actAs("authenticated",admin);
    await db.query("select review_property($1,'publish')",[id]);
    await actAs("anon");
    assert.deepEqual(await contact(),[{phone:ownerPhone}]);
    assert.deepEqual(await lookupBySlug(), [{id}]);
    assert.deepEqual(await readChoice(),[{choice:"no"}]);
    assert.deepEqual((await db.query("select public_details ? 'contact' as exposed from properties where id=$1",[id])).rows,[{exposed:false}]);
    await assert.rejects(db.query("select details from properties"),/permission denied/);
    await actAs("authenticated",admin);
    await db.query("update properties set details=$2 where id=$1",[id,fields("yes")]);
    await actAs("anon");
    assert.deepEqual(await readChoice(),[{choice:"yes"}]);
    for (const visibility of ["company","eligible_members"]) {
      await actAs("authenticated",admin);
      await db.query("select admin_set_property_visibility($1,$2,false)",[id,visibility]);
      await actAs("anon");
      assert.deepEqual(await contact(),[{phone:"7788998459"}]);
    }
    await actAs("authenticated",viewer);
    assert.deepEqual((await db.query("select details from properties where id=$1",[id])).rows,[]);
    await assert.rejects(db.query("select admin_set_property_visibility($1,'public',false)",[id]),/not_authorized/);
    await actAs("authenticated",admin);
    await db.query("update properties set deleted_at=now() where id=$1", [id]);
    await actAs("anon");
    assert.deepEqual(await lookupBySlug(), []);
    await actAs("authenticated",admin);
    await db.query("update properties set deleted_at=null,status='archived' where id=$1", [id]);
    await actAs("anon");
    assert.deepEqual(await lookupBySlug(), []);
  } finally {
    await db.close();
  }
});
