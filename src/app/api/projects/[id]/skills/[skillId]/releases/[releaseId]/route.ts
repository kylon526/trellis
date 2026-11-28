import { NextResponse } from "next/server";
import { getSkillRelease, toReleaseErrorResponse } from "@/src/features/authoring/releases";
import { requireAuthenticatedSupabase } from "@/src/infrastructure/supabase/route-auth";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string; skillId: string; releaseId: string }> }) {
  try {
    const auth = await requireAuthenticatedSupabase();
    if ("response" in auth) return auth.response;
    const { id: projectId, skillId, releaseId } = await params;
    return NextResponse.json({ release: await getSkillRelease(auth.supabase, projectId, skillId, releaseId) });
  } catch (error) { return toReleaseErrorResponse(error); }
}
