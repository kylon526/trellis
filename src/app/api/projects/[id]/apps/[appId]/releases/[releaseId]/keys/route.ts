import { NextResponse } from "next/server";
import { toReleaseErrorResponse } from "@/src/features/authoring/releases";
import { requireAppAuthor } from "@/src/features/apps/author-auth";
import { issueProductionKey } from "@/src/features/apps/publication";
export async function POST(req: Request, { params }: { params: Promise<{ id: string; appId: string; releaseId: string }> }) {
  try {
    const auth = await requireAppAuthor(req); if ("response" in auth) return auth.response;
    const { id, appId, releaseId } = await params;
    return NextResponse.json(await issueProductionKey(auth.supabase, auth.user.id, id, appId, releaseId, await req.json()), { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (error) { return toReleaseErrorResponse(error); }
}
