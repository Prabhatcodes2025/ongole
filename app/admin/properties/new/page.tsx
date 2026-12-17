import type{Metadata}from"next";
import Link from"next/link";
import{redirect}from"next/navigation";
import{AdminNavigation}from"@/src/components/admin-navigation";
import{DashboardPropertyDraftForm}from"@/src/components/property-posting-workflow";
import{getPublicPropertyCatalog}from"@/src/lib/masters/public";
import{createSupabaseServerClient}from"@/src/lib/supabase/server";

export const dynamic="force-dynamic";
export const metadata:Metadata={title:"Add property",robots:{index:false,follow:false}};

export default async function AdminNewPropertyPage({searchParams}:{searchParams:Promise<{ownerId?:string}>}){
  const params=await searchParams,supabase=await createSupabaseServerClient(),{data:auth}=await supabase.auth.getUser();
  if(!auth.user)redirect("/login?returnTo=/admin/properties/new");
  const[{data:canManage},{data:canReadUsers},catalog]=await Promise.all([
    supabase.rpc("has_permission",{required_permission:"properties.manage"}),
    supabase.rpc("has_permission",{required_permission:"users.read"}),
    getPublicPropertyCatalog(),
  ]);
  if(!canManage)redirect("/dashboard");
  const ownerId=/^[0-9a-f-]{36}$/i.test(params.ownerId||"")?params.ownerId!:auth.user.id;
  const{data:selectedOwner}=await supabase.from("profiles").select("id,full_name,email,mobile,status").eq("id",ownerId).maybeSingle();
  if(!selectedOwner||selectedOwner.status!=="active")redirect("/admin/properties/new?error=owner");
  const{data:owners}=canReadUsers?await supabase.from("profiles").select("id,full_name,email,mobile,account_type").eq("status","active").order("full_name").limit(500):{data:null};
  return <main id="main" className="portal-page admin-portal"><div className="shell">
    <nav className="breadcrumbs"><Link href="/admin">Admin</Link><span>›</span><Link href="/admin/properties">Properties</Link><span>›</span><span>Add Property</span></nav>
    <div className="portal-title"><div><p className="eyebrow">Unlimited administrator posting</p><h1>Add Property</h1><p>Create a draft for an active owner. Administrator posting is permission-based and does not consume the owner&apos;s public listing quota.</p></div><Link className="button button-light" href="/admin/properties">Back to Properties</Link></div>
    <AdminNavigation/>
    {owners&&<section className="portal-section"><form className="admin-filters"><label>Property owner<select name="ownerId" defaultValue={selectedOwner.id}>{owners.map(owner=><option key={owner.id} value={owner.id}>{owner.full_name||owner.email||owner.mobile||owner.id} · {owner.account_type}</option>)}</select></label><button className="button button-small">Use owner</button></form></section>}
    <section className="portal-section"><p className="form-note">Creating for <strong>{selectedOwner.full_name||selectedOwner.email||selectedOwner.mobile}</strong>. Membership, subscription and public posting quotas do not apply to this authorized administrator workflow. Image size, count, validation and rate limits remain enforced.</p><DashboardPropertyDraftForm catalog={catalog} ownerId={selectedOwner.id} adminContext/></section>
  </div></main>;
}
