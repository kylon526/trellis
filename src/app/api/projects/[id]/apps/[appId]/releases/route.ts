import { NextResponse } from "next/server";
import { toReleaseErrorResponse } from "@/src/features/authoring/releases";
import { requireAppAuthor } from "@/src/features/apps/author-auth";
import { listAppReleases, publishApp } from "@/src/features/apps/publication";
type Context = { params: Promise<{ id: string; appId: string }> };
export async function GET(req: Request, { params }: Context) {
  try {
    const auth = await requireAppAuthor(req); if ("response" in auth) return auth.response;
    const { id, appId } = await params;
    return NextResponse.json({ releases: await listAppReleases(auth.supabase, id, appId) });
  } catch (error) { return toReleaseErrorResponse(error); }
}
export async function POST(req: Request, { params }: Context) {
  try {
    const auth = await requireAppAuthor(req); if ("response" in auth) return auth.response;
    const { id, appId } = await params;
    const release = await publishApp(auth.supabase, auth.user.id, id, appId, await req.json());
    return NextResponse.json({ release, endpoint: `/api/apps/${appId}/releases/v${release.version}/{entryPointId}/run` }, { status: 201 });
  } catch (error) { return toReleaseErrorResponse(error); }
}
