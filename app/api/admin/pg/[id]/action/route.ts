import {revalidatePublicListings} from "@/src/lib/properties/revalidate-public-listings";
import {NextRequest,NextResponse} from "next/server";
import {z} from "zod";
import {createSupabaseServerClient} from "@/src/lib/supabase/server";
import {requestData} from "@/src/lib/request";
const schema=z.object({action:z.enum(["feature","unfeature","verify","unverify","pin","unpin","archive","activate"])});
export async function POST(request:NextRequest,{params}:{params:Promise<{id:string}>}){
  const {id}=await params;const origin=request.headers.get("origin");if(origin&&origin!==request.nextUrl.origin)return NextResponse.json({error:"Invalid request origin."},{status:403});
  const parsed=schema.safeParse(await requestData(request));if(!parsed.success)return NextResponse.json({error:"Invalid moderation action."},{status:400});
  const supabase=await createSupabaseServerClient();const {data:auth}=await supabase.auth.getUser();if(!auth.user)return NextResponse.json({error:"Authentication required."},{status:401});
  const {data:allowed}=await supabase.rpc("has_permission",{required_permission:"pg.manage"});if(!allowed)return NextResponse.json({error:"Permission denied."},{status:403});
  const {data:pg}=await supabase.from("pg_listings").select("property_id").eq("id",id).maybeSingle();if(!pg)return NextResponse.json({error:"PG not found."},{status:404});
  const {error}=await supabase.rpc("admin_bulk_pg_action",{target_pgs:[id],bulk_action:parsed.data.action});
  if(error)return NextResponse.json({error:"The moderation action failed.",detail:error.message},{status:409});
  revalidatePublicListings("pg");
  return NextResponse.redirect(new URL(`/admin/pg/${id}`,request.url),303);
}
