import {NextResponse} from "next/server";
import {createSupabaseServerClient} from "@/src/lib/supabase/server";
import {reconcileAuthenticatedProfile} from "@/src/lib/auth/session";
export const dynamic="force-dynamic";
export async function GET(request:Request){
  const supabase=await createSupabaseServerClient();
  const {data:auth}=await supabase.auth.getUser();
  const headers={"Cache-Control":"no-store"};
  if(!auth.user){
    if(new URL(request.url).searchParams.get("guest")==="ok")return new NextResponse(null,{status:204,headers});
    return NextResponse.json({error:"Authentication required."},{status:401,headers});
  }
  const profile=await reconcileAuthenticatedProfile(supabase,auth.user);
  if(!profile.ok)return NextResponse.json({error:"Account profile is unavailable."},{status:403,headers});
  const [{data,error},{data:identity}]=await Promise.all([
    supabase.rpc("get_current_auth_context"),
    supabase.from("profiles").select("full_name").eq("id",auth.user.id).maybeSingle(),
  ]);
  if(error||!data)return NextResponse.json({error:"Authorization context is unavailable."},{status:503,headers});
  const context=data&&typeof data==="object"&&!Array.isArray(data)?data as Record<string,unknown>:{};
  return NextResponse.json({...context,display_name:identity?.full_name||auth.user.email?.split("@")[0]||"Account"},{headers});
}
