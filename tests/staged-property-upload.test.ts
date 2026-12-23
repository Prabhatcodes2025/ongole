import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { pathToFileURL } from "node:url";

const read = (file: string) => readFile(new URL(file, import.meta.url), "utf8");
const pglite = process.env.PGLITE_MODULE;
const owner = "00000000-0000-4000-8000-000000000001";
const stranger = "00000000-0000-4000-8000-000000000002";
const property = "00000000-0000-4000-8000-000000000003";
const attempt = "00000000-0000-4000-8000-000000000004";

test("every site photo form uses the private staged flow", async () => {
  for (const page of [
    "../app/dashboard/properties/[id]/page.tsx",
    "../app/dashboard/pg/[id]/page.tsx",
    "../app/admin/properties/[id]/edit/page.tsx",
  ]) assert.match(await read(page), /<PropertyPhotoUploadForm\b/);
  for (const flow of ["property", "pg"]) assert.match(await read(`../src/components/${flow}-posting-workflow.tsx`), /await uploadPropertyPhotos\(/);
  const client = await read("../src/lib/images/upload-property-photos.ts");
  assert.match(client, /storage\/v1\/object\/property-upload-staging/);
  assert.match(client, /xhr\.send\(file\)/);
  assert.doesNotMatch(client, /service_role|SERVICE_ROLE/);
});

test("isolated SQL exercises upload tickets, authenticated cutover, trusted commit and rollback", { skip: !pglite }, async () => {
  const { PGlite } = await import(pathToFileURL(pglite!).href);
  const db = new PGlite();
  const query = (sql: string, values: unknown[] = []) => db.query(sql, values);
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role bypassrls;
      create schema auth; create schema storage;
      create function auth.uid() returns uuid language sql stable as $$
        select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
      $$;
      grant usage on schema auth,storage to authenticated,service_role;
      create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
      create table storage.objects(bucket_id text,name text primary key);
      create table public.properties(id uuid primary key,owner_id uuid,status text,deleted_at timestamptz);
      create table public.profiles(id uuid primary key,status text);
      create table public.pg_listings(property_id uuid);
      create table public.user_roles(user_id uuid,role_id uuid);
      create table public.role_permissions(role_id uuid,permission_id uuid);
      create table public.permissions(id uuid,code text);
      create table public.property_media(id uuid primary key,property_id uuid,storage_path text,media_type text,
        original_filename text,mime_type text,byte_size bigint,width integer,height integer,
        processing_status text,is_cover boolean,sort_order integer,variants jsonb);
      alter table storage.objects enable row level security;
      alter table public.property_media enable row level security;
      create policy legacy_objects on storage.objects to authenticated using (bucket_id='property-media') with check (bucket_id='property-media');
      create policy legacy_media on public.property_media to authenticated using (true) with check (true);
      grant select,insert,update on storage.objects,public.property_media to authenticated;
      grant all on all tables in schema public,storage to service_role;
      insert into public.properties values ('${property}','${owner}','draft',null);
      insert into public.profiles values ('${owner}','active'),('${stranger}','active');
    `);
    await db.exec(await read("../supabase/migrations/202612210001_private_property_uploads.sql"));
    await db.exec("set role service_role");
    const { rows: [item] } = await query("select public.issue_property_upload_ticket($1,$2,false,'photo.heic',15728640) as id", [owner, property]);
    const ticket = String(item.id);
    const path = `${owner}/${ticket}`;
    await db.exec("reset role; set role authenticated");
    await query("select set_config('request.jwt.claim.sub',$1,false)", [stranger]);
    await assert.rejects(() => query("insert into storage.objects values ('property-upload-staging',$1)", [path]), /row-level security/i);
    await query("select set_config('request.jwt.claim.sub',$1,false)", [owner]);
    await query("insert into storage.objects values ('property-upload-staging',$1)", [path]);
    assert.equal((await query("select name from storage.objects where bucket_id='property-upload-staging'")).rows.length, 0);
    await assert.rejects(() => query("select public.finish_property_upload_ticket($1,$2,'{}')", [ticket, attempt]), /permission denied/i);

    await db.exec("reset role");
    await db.exec(await read("../supabase/cutovers/20261221_enforce_property_image_processing.sql"));
    await db.exec("set role authenticated");
    await assert.rejects(() => query("insert into storage.objects values ('property-media','unprocessed-path')"), /row-level security/i);
    await assert.rejects(() => query("insert into public.property_media(id,media_type,storage_path) values (gen_random_uuid(),'image','unprocessed-path')"), /row-level security/i);
    await db.exec("reset role; set role service_role");
    const data = JSON.stringify({ storage_path: "trusted.webp", byte_size: 200, width: 600, height: 400, variants: {} });
    await query("update public.property_upload_tickets set attempt=$2,leased_until=now()+interval '90 seconds' where id=$1", [ticket, attempt]);
    await query("select public.finish_property_upload_ticket($1,$2,$3)", [ticket, attempt, data]);
    await assert.rejects(() => query("select public.finish_property_upload_ticket($1,$2,$3)", [ticket, attempt, data]), /photo_ticket_unavailable/);
    const finished = await query("select id,is_cover,sort_order,storage_path from public.property_media");
    assert.deepEqual(finished.rows, [{ id: ticket, is_cover: true, sort_order: 0, storage_path: "trusted.webp" }]);
    await db.exec("reset role; set role authenticated");
    const blocked = await query("update public.property_media set storage_path='other.webp' returning id");
    assert.equal(blocked.rows.length, 0);
    await db.exec("reset role");
    await db.exec(await read("../supabase/cutovers/20261221_rollback_property_image_enforcement.sql"));
    await db.exec("set role authenticated");
    await query("insert into storage.objects values ('property-media','legacy-rollback-path')");
  } finally {
    await db.close();
  }
});
