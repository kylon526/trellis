import { NextResponse } from "next/server";
import { createAgentRelease, listAgentReleases, toReleaseErrorResponse } from "@/src/features/authoring/releases";
import { requireAuthenticatedSupabase } from "@/src/infrastructure/supabase/route-auth";
import { safeLogActivity, getRequestId } from "@/src/infrastructure/activity-log";

type Context = { params: Promise<{ id: string; agentId: string }> };
export async function GET(_req: Request, { params }: Context) {
  try {
    const auth = await requireAuthenticatedSupabase();
    if ("response" in auth) return auth.response;
    const { id: projectId, agentId } = await params;
    return NextResponse.json({ releases: await listAgentReleases(auth.supabase, projectId, agentId) });
  } catch (error) { return toReleaseErrorResponse(error); }
}
export async function POST(req: Request, { params }: Context) {
  try {
    const auth = await requireAuthenticatedSupabase();
    if ("response" in auth) return auth.response;
    const { id: projectId, agentId } = await params;
    const release = await createAgentRelease(auth.supabase, auth.user.id, projectId, agentId, await req.json());
    await safeLogActivity(auth.supabase, { actorId: auth.user.id, actorType: "user", projectId,
      entityType: "agent", entityId: agentId, action: "released", requestId: getRequestId(req),
      summary: { releaseId: release.id, version: release.version, contentHash: release.content_hash } });
    return NextResponse.json({ release }, { status: 201 });
  } catch (error) { return toReleaseErrorResponse(error); }
}
