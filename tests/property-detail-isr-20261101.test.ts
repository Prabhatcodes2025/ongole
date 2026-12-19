import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";

const read=(path:string)=>readFile(new URL(path,import.meta.url),"utf8");

test("property detail keeps ISR and public data independent of request cookies",async()=>{
  const[page,properties,header]=await Promise.all([read("../app/property/[slug]/page.tsx"),read("../src/lib/properties/public.ts"),read("../src/components/site-header.tsx")]);
  assert.match(page,/export const revalidate=300/);
  assert.match(page,/generateStaticParams/);
  assert.match(page,/generateMetadata/);
  assert.match(properties,/\.in\("status", \["published","expired"\]\)\.is\("deleted_at", null\)/);
  assert.doesNotMatch(page+properties+header,/createSupabaseServerClient|from "next\/headers"|cookies\(|headers\(/);
});

test("listing slugs resolve on demand and a failed public query cannot become a cached 404", async () => {
  const [propertyPage, pgPage, properties, pgs, verifier] = await Promise.all([
    read("../app/property/[slug]/page.tsx"),
    read("../app/paying-guest/[slug]/page.tsx"),
    read("../src/lib/properties/public.ts"),
    read("../src/lib/pg/public.ts"),
    read("../scripts/verify-supabase.mjs"),
  ]);
  for (const page of [propertyPage, pgPage]) {
    assert.match(page, /export const dynamicParams=true/);
    assert.match(page, /await params/);
  }
  const lookup = properties.split("export async function getPublicProperty(slug: string)")[1].split("export async function getSimilarProperties")[0];
  assert.match(lookup, /eq\("slug", slug\)\.maybeSingle\(\)/);
  assert.match(lookup, /if \(!result\.error && !result\.data\).*eq\("reference_no", slug\)/);
  assert.match(lookup, /if \(result\.error\) \{[\s\S]+?throw new Error/);
  assert.match(lookup, /if \(pg\.data\) return null/);
  assert.match(pgs, /eq\("properties\.slug",slug\)/);
  assert.match(verifier, /202612140001_protect_property_listing_contact\.sql/);
  assert.match(verifier, /private listing details/);
});

test("successful single and bulk publication invalidate public listings, detail pages and sitemap", async () => {
  const [cache, ...routes] = await Promise.all([
    read("../src/lib/properties/revalidate-public-listings.ts"),
    read("../app/api/admin/properties/[id]/status/route.ts"),
    read("../app/api/admin/properties/bulk/route.ts"),
    read("../app/api/admin/pg/[id]/status/route.ts"),
    read("../app/api/admin/pg/bulk/route.ts"),
  ]);
  for (const path of ["/property/[slug]", "/paying-guest/[slug]", "/sitemap.xml"]) {
    assert.ok(cache.includes(`revalidatePath("${path}"`), path);
  }
  routes.forEach((route, index) => assert.ok(route.includes(`revalidatePublicListings("${index < 2 ? "property" : "pg"}")`)));
});
