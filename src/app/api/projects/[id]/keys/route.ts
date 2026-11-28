import { NextResponse } from "next/server";
import { toReleaseErrorResponse } from "@/src/features/authoring/releases";
import { requireAppAuthor } from "@/src/features/apps/author-auth";
import { listProjectKeys } from "@/src/features/apps/keys";

/** Key metadata for every App in the project; never token hashes. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const auth = await requireAppAuthor(req); if ("response" in auth) return auth.response;
    const { id } = await params;
    return NextResponse.json(await listProjectKeys(auth.supabase, id), { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return toReleaseErrorResponse(error); }
}
