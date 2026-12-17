import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { AdminNavigation } from "@/src/components/admin-navigation";
import { PropertyDeletionControls } from "@/src/components/admin/property-deletion-controls";
import { PERMISSIONS } from "@/src/lib/auth/permissions";
import { createSupabaseServerClient } from "@/src/lib/supabase/server";
import {PendingSubmitButton} from "@/src/components/pending-submit-button";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Review property", robots: { index: false, follow: false } };

export default async function ReviewPropertyPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params, supabase = await createSupabaseServerClient(), { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect(`/login?returnTo=/admin/properties/${id}`);
  const [{ data: canRead }, { data: canManage }, { data: context }] = await Promise.all([
    supabase.rpc("has_permission", { required_permission: PERMISSIONS.propertiesRead }),
    supabase.rpc("has_permission", { required_permission: PERMISSIONS.propertiesManage }),
    supabase.rpc("get_current_auth_context")
  ]);
  if (!canRead) redirect("/dashboard");
  const { data: p } = await supabase.from("properties").select("*,profiles!properties_owner_id_fkey(full_name,reference_no,email,mobile),property_media(id,storage_path,processing_status,is_cover,sort_order,alt_text,media_type),pg_listings(id)").eq("id", id).single();
  if (!p) notFound();
  if (Array.isArray(p.pg_listings) ? p.pg_listings.length > 0 : Boolean(p.pg_listings)) redirect("/admin/pg");
  const [{ data: history }, { data: audit }] = await Promise.all([
    supabase.from("property_status_history").select("id,from_status,to_status,reason,created_at").eq("property_id", id).order("created_at", { ascending: false }),
    supabase.from("audit_logs").select("id,action,outcome,created_at").eq("entity_type", "property").eq("entity_reference", p.reference_no).order("created_at", { ascending: false }).limit(30)
  ]);
  const owner = Array.isArray(p.profiles) ? p.profiles[0] : p.profiles;
  const roles = Array.isArray(context?.roles) ? context.roles : [];
  const isSuperAdmin = roles.some((role: unknown) => typeof role === "string" ? role === "super_admin" : Boolean(role && typeof role === "object" && "code" in role && (role as { code: string }).code === "super_admin"));
  const awaiting=p.status==="pending_review",mayReview=p.status==="pending_review"&&canManage;
  return <main id="main" className="portal-page admin-portal"><div className="shell">
    <nav className="breadcrumbs"><Link href="/admin">Admin</Link><span>›</span><Link href="/admin/properties">Properties</Link><span>›</span><span>{p.reference_no}</span></nav>
    <div className="portal-title"><div><p className="eyebrow">{p.reference_no}</p><h1>{p.title}</h1><p>{p.locality_text}, {p.city_text} · <span className={`status status-${p.status}`}>{p.status.replaceAll("_", " ")}</span></p></div><div className="button-row">{canManage&&<Link className="button button-light" href={`/admin/properties/${id}/edit`}>Edit Property Details</Link>}{p.status === "published" && p.slug && <Link className="button" href={`/property/${p.slug}`}>Public page</Link>}</div></div>
    <AdminNavigation/><div className="review-layout"><section className="portal-section"><h2>Submitted information</h2><dl className="review-facts">
      <div><dt>Owner</dt><dd><Link href={`/admin/users/${p.owner_id}`}>{owner?.full_name || "Owner"}</Link><br/>{owner?.reference_no} · {owner?.mobile || owner?.email}</dd></div><div><dt>Transaction</dt><dd>{p.transaction_type}</dd></div><div><dt>{p.details?.category === "dev-jv" ? "Present Market Price" : "Price"}</dt><dd>₹{Number(p.price_inr || 0).toLocaleString("en-IN")}</dd></div><div><dt>Area</dt><dd>{p.area_value} {p.area_unit}</dd></div><div><dt>Contact</dt><dd>{p.contact_visibility}</dd></div><div><dt>Map</dt><dd>{p.is_premium ? "Exact map permitted" : "Locality only"}</dd></div><div><dt>Flags</dt><dd>{[p.is_verified && "Priority Listing", p.is_featured && "Featured", p.is_pinned && "Pinned"].filter(Boolean).join(", ") || "None"}</dd></div><div className="wide"><dt>Description</dt><dd>{p.description}</dd></div><div className="wide"><dt>Additional fields</dt><dd><pre>{JSON.stringify(p.details, null, 2)}</pre></dd></div>
    </dl><h2>Media checks</h2>{p.property_media?.length ? <ul className="activity-list">{p.property_media.map((item: { id: string; storage_path: string; processing_status: string; is_cover: boolean; media_type: string }) => <li key={item.id}><strong>{item.is_cover ? "Cover · " : ""}{item.media_type}</strong><span>{item.processing_status} · {item.storage_path}</span></li>)}</ul> : <p>No media records.</p>}
    <h2>Property history</h2><ol className="timeline">{history?.map(item => <li key={item.id}><strong>{item.to_status.replaceAll("_", " ")}</strong><span>{new Date(item.created_at).toLocaleString("en-IN")}</span>{item.reason && <p>{item.reason}</p>}</li>)}</ol><h2>Audit trail</h2><ol className="activity-list">{audit?.map(item => <li key={item.id}><strong>{item.action}</strong><span>{item.outcome} · {new Date(item.created_at).toLocaleString("en-IN")}</span></li>)}</ol></section>
    <aside className="review-actions"><p className="eyebrow">Decision</p><h2>Review outcome</h2>{p.status === "draft" && <>{canManage?<form action={`/api/admin/properties/${id}/status`} method="post"><PendingSubmitButton name="action" value="submit" pendingText="Submitting…">Submit for review</PendingSubmitButton></form>:<p className="form-message">This property is still a draft until the owner submits it for review.</p>}</>}{awaiting && !canManage && <p className="form-message error" role="alert">This account can view the queue but cannot approve properties.</p>}{mayReview && <><form action={`/api/admin/properties/${id}/status`} method="post"><PendingSubmitButton name="action" value="approve" pendingText="Approving…">Approve property</PendingSubmitButton></form><form className="stack-form" action={`/api/admin/properties/${id}/status`} method="post"><label>Decision reason<textarea required name="reason" rows={4}/></label><PendingSubmitButton className="button button-light" name="action" value="request_changes" pendingText="Requesting changes…">Request changes</PendingSubmitButton><PendingSubmitButton className="danger-button" name="action" value="reject" pendingText="Rejecting…">Reject</PendingSubmitButton></form></>}
    {p.status === "approved" && canManage && <form action={`/api/admin/properties/${id}/status`} method="post"><PendingSubmitButton name="action" value="publish" pendingText="Publishing…">Publish listing</PendingSubmitButton></form>}{["approved", "published"].includes(p.status) && canManage && <form className="stack-form" action={`/api/admin/properties/${id}/status`} method="post"><label>Revision reason<textarea required name="reason" rows={3}/></label><PendingSubmitButton className="button button-light" name="action" value="request_changes" pendingText="Returning…">Return to owner for changes</PendingSubmitButton><PendingSubmitButton className="danger-button" name="action" value="archive" pendingText="Archiving…">Hide / archive</PendingSubmitButton></form>}
    <hr/><h2>Visibility controls</h2>{canManage && <form className="stack-form" action={`/api/admin/properties/${id}/visibility`} method="post"><label>Contact visibility<select name="contactVisibility" defaultValue={p.contact_visibility}><option value="company">Company only</option><option value="eligible_members">Eligible members</option><option value="public">Public owner contact</option></select></label><label className="check-label"><input type="checkbox" name="mapVisible" value="true" defaultChecked={p.is_premium}/>Permit exact map</label><PendingSubmitButton className="button button-light" pendingText="Saving…">Save visibility</PendingSubmitButton></form>}
    {canManage && <form className="stack-form" action="/api/admin/properties/bulk" method="post"><input type="hidden" name="ids" value={id}/><PendingSubmitButton name="action" value={p.is_verified ? "unverify" : "verify"} pendingText="Updating…">{p.is_verified ? "Remove Priority Listing" : "Mark as Priority Listing"}</PendingSubmitButton><PendingSubmitButton name="action" value={p.is_featured ? "unfeature" : "feature"} pendingText="Updating…">{p.is_featured ? "Remove feature" : "Feature property"}</PendingSubmitButton><PendingSubmitButton name="action" value={p.is_pinned ? "unpin" : "pin"} pendingText="Updating…">{p.is_pinned ? "Unpin" : "Pin property"}</PendingSubmitButton></form>}
    {canManage && <><hr/><h2>Deletion and recovery</h2><PropertyDeletionControls id={id} reference={p.reference_no} title={p.title} deleted={Boolean(p.deleted_at)} allowPermanent={isSuperAdmin}/></>}
    <p className="form-note">Every privileged action is recorded in the protected audit log.</p></aside></div>
  </div></main>;
}
