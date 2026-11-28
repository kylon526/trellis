import { NextResponse } from "next/server";
import { toReleaseErrorResponse } from "@/src/features/authoring/releases";
import { requireAppAuthor } from "@/src/features/apps/author-auth";
import { getAppLifecycle } from "@/src/features/apps/lifecycle";
type Context = { params: Promise<{ id: string; appId: string; releaseId: string }> };
export async function GET(req: Request, { params }: Context) {
  try {
    const auth = await requireAppAuthor(req); if ("response" in auth) return auth.response;
    const { id, appId, releaseId } = await params;
    return NextResponse.json({ lifecycle: await getAppLifecycle(auth.supabase, auth.user.id, id, appId, releaseId) }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return toReleaseErrorResponse(error); }
}
