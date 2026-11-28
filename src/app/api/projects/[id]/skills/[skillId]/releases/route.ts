import { NextResponse } from "next/server";
import { createSkillRelease, listSkillReleases, toReleaseErrorResponse } from "@/src/features/authoring/releases";
import { requireAuthenticatedSupabase } from "@/src/infrastructure/supabase/route-auth";
import { safeLogActivity, getRequestId } from "@/src/infrastructure/activity-log";

type Context = { params: Promise<{ id: string; skillId: string }> };
export async function GET(_req: Request, { params }: Context) {
  try {
    const auth = await requireAuthenticatedSupabase();
    if ("response" in auth) return auth.response;
    const { id: projectId, skillId } = await params;
    return NextResponse.json({ releases: await listSkillReleases(auth.supabase, projectId, skillId) });
  } catch (error) { return toReleaseErrorResponse(error); }
}
export async function POST(req: Request, { params }: Context) {
  try {
    const auth = await requireAuthenticatedSupabase();
    if ("response" in auth) return auth.response;
    const { id: projectId, skillId } = await params;
    const release = await createSkillRelease(auth.supabase, auth.user.id, projectId, skillId, await req.json());
    await safeLogActivity(auth.supabase, { actorId: auth.user.id, actorType: "user", projectId,
      entityType: "skill", entityId: skillId, action: "released", requestId: getRequestId(req),
      summary: { releaseId: release.id, version: release.version, contentHash: release.content_hash } });
    return NextResponse.json({ release }, { status: 201 });
  } catch (error) { return toReleaseErrorResponse(error); }
}
