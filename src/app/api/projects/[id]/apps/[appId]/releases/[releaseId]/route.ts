import { NextResponse } from "next/server";
import { toReleaseErrorResponse } from "@/src/features/authoring/releases";
import { requireAppAuthor } from "@/src/features/apps/author-auth";
import { getApp } from "@/src/features/apps/service";
import { getAppRelease } from "@/src/features/apps/resolve";
export async function GET(req: Request, { params }: { params: Promise<{ id: string; appId: string; releaseId: string }> }) {
  try {
    const auth = await requireAppAuthor(req); if ("response" in auth) return auth.response;
    const { id, appId, releaseId } = await params;
    return NextResponse.json({ release: await getAppRelease(auth.supabase, await getApp(auth.supabase, id, appId), releaseId) });
  } catch (error) { return toReleaseErrorResponse(error); }
}
