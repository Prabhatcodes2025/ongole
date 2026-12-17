import assert from"node:assert/strict";
import{readFile}from"node:fs/promises";
import test from"node:test";
import{canAccessAdminDashboard}from"../src/lib/auth/admin-access";

const read=(path:string)=>readFile(new URL(path,import.meta.url),"utf8");

test("admin dashboard visibility uses active server permissions on desktop and mobile",async()=>{
  assert.equal(canAccessAdminDashboard({profile_status:"active",permissions:["properties.manage"]}),true);
  assert.equal(canAccessAdminDashboard({profile_status:"blocked",permissions:["properties.manage"]}),false);
  assert.equal(canAccessAdminDashboard({profile_status:"active",permissions:[]}),false);
  const[header,menu,mobile]=await Promise.all([read("../src/components/public-header-session.tsx"),read("../src/components/account-menu.tsx"),read("../src/components/public-navigation.tsx")]);
  assert.match(header,/canAccessAdminDashboard\(context\)/);
  assert.match(menu,/Admin Dashboard/);
  assert.match(mobile,/account\.canAccessAdmin[\s\S]*Admin Dashboard/);
});

test("administrator property creation is explicit, owner-scoped and permission checked",async()=>{
  const[route,page,list]=await Promise.all([read("../app/api/properties/route.ts"),read("../app/admin/properties/new/page.tsx"),read("../app/admin/properties/page.tsx")]);
  assert.match(route,/required_permission:"properties\.manage"/);
  assert.match(route,/owner\.status!=="active"/);
  assert.match(route,/event_action:administrative\?"property\.admin_create"/);
  assert.match(page,/DashboardPropertyDraftForm[^>]+ownerId=\{selectedOwner\.id\} adminContext/);
  assert.match(list,/href="\/admin\/properties\/new"/);
});

test("database bypass is permission-based and never consumes an owner's public quota",async()=>{
  const sql=await read("../supabase/migrations/202612170001_admin_unlimited_property_posting.sql");
  assert.match(sql,/privileged:=public\.has_permission\('properties\.manage'\)/);
  assert.match(sql,/if privileged then[\s\S]+property\.privileged_posting_bypass[\s\S]+return;/);
  assert.match(sql,/if property_owner<>auth\.uid\(\) then raise exception 'not_authorized'/);
  assert.match(sql,/used_count>=1\+grant_count/);
  assert.doesNotMatch(sql,/999|9999|999999/);
  assert.doesNotMatch(sql,/disable row level security/i);
});
