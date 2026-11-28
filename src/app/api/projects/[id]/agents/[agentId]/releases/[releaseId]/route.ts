import { NextResponse } from "next/server";
import { getAgentRelease, toReleaseErrorResponse } from "@/src/features/authoring/releases";
import { requireAuthenticatedSupabase } from "@/src/infrastructure/supabase/route-auth";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string; agentId: string; releaseId: string }> }) {
  try {
    const auth = await requireAuthenticatedSupabase();
    if ("response" in auth) return auth.response;
    const { id: projectId, agentId, releaseId } = await params;
    return NextResponse.json({ release: await getAgentRelease(auth.supabase, projectId, agentId, releaseId) });
  } catch (error) { return toReleaseErrorResponse(error); }
}
