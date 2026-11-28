import { NextResponse } from "next/server";
import { toReleaseErrorResponse } from "@/src/features/authoring/releases";
import { requireAppAuthor } from "@/src/features/apps/author-auth";
import { listAppKeys, issuePreviewKey } from "@/src/features/apps/keys";
export async function GET(req: Request, { params }: { params: Promise<{ id: string; appId: string }> }) {
  try {
    const auth = await requireAppAuthor(req); if ("response" in auth) return auth.response;
    const { id, appId } = await params;
    return NextResponse.json({ keys: await listAppKeys(auth.supabase, id, appId), previewUrl: `/api/apps/${appId}/preview/{entryPointId}/run` }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return toReleaseErrorResponse(error); }
}

export async function POST(req: Request, { params }: { params: Promise<{ id: string; appId: string }> }) {
  try {
    const auth = await requireAppAuthor(req); if ("response" in auth) return auth.response;
    const { id, appId } = await params;
    return NextResponse.json(await issuePreviewKey(auth.supabase, auth.user.id, id, appId), { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (error) { return toReleaseErrorResponse(error); }
}
