import {NextResponse} from "next/server";
import {getPublicPropertyContact} from "@/src/lib/properties/public";

export const dynamic = "force-dynamic";

export async function GET(_request: Request, {params}: {params: Promise<{id: string}>}) {
  const {id} = await params;
  const headers = {"Cache-Control": "private, no-store"};
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) {
    return NextResponse.json(null, {status: 404, headers});
  }
  return NextResponse.json(await getPublicPropertyContact({id}), {headers});
}
