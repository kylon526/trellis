import { NextResponse } from "next/server";
import { ReleaseError, toReleaseErrorResponse } from "@/src/features/authoring/releases";
import { requireAppAuthor } from "@/src/features/apps/author-auth";
import { releaseRelationships } from "@/src/features/apps/dependencies";
export async function GET(req: Request, { params }: { params: Promise<{ id: string; kind: string; releaseId: string }> }) {
  try {
    const auth = await requireAppAuthor(req); if ("response" in auth) return auth.response;
    const { id, kind, releaseId } = await params;
    if (kind !== "skill" && kind !== "agent") throw new ReleaseError("INVALID_REQUEST", 400, "Choose a Skill or Agent release.");
    return NextResponse.json(await releaseRelationships(auth.supabase, id, kind, releaseId));
  } catch (error) { return toReleaseErrorResponse(error); }
}
