import { NextResponse } from "next/server";
import { draftAgentReleaseNotes, toReleaseErrorResponse } from "@/src/features/authoring/releases";
import { requireAuthenticatedSupabase } from "@/src/infrastructure/supabase/route-auth";
import { enforceRequestPolicy } from "@/src/infrastructure/security/request-policy";

export const runtime = "nodejs";
export const maxDuration = 30;

/** Drafts a changelog summary and release notes for the next Agent release from the saved working copy. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string; agentId: string }> }) {
  try {
    const auth = await requireAuthenticatedSupabase();
    if ("response" in auth) return auth.response;
    const denied = enforceRequestPolicy(req, { key: "agents:release-notes", userId: auth.user.id, maxRequests: 20, windowMs: 60_000 });
    if (denied) return denied;
    const { id, agentId } = await params;
    return NextResponse.json(await draftAgentReleaseNotes(auth.supabase, id, agentId, await req.json()));
  } catch (error) { return toReleaseErrorResponse(error); }
}
