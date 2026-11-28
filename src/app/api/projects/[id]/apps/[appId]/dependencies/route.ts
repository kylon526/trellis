import { NextResponse } from "next/server";
import { toReleaseErrorResponse } from "@/src/features/authoring/releases";
import { requireAppAuthor } from "@/src/features/apps/author-auth";
import { appDependencies } from "@/src/features/apps/dependencies";
export async function GET(req: Request, { params }: { params: Promise<{ id: string; appId: string }> }) {
  try {
    const auth = await requireAppAuthor(req); if ("response" in auth) return auth.response;
    const { id, appId } = await params;
    return NextResponse.json({ entries: await appDependencies(auth.supabase, id, appId) });
  } catch (error) { return toReleaseErrorResponse(error); }
}
