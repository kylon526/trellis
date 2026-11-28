import { NextResponse } from "next/server";
import { toReleaseErrorResponse } from "@/src/features/authoring/releases";
import { requireAppAuthor } from "@/src/features/apps/author-auth";
import { draftAppReleaseNotes } from "@/src/features/apps/release-notes";
import { enforceRequestPolicy } from "@/src/infrastructure/security/request-policy";

export const runtime = "nodejs";
export const maxDuration = 30;

/** Drafts a changelog summary and release notes for the next App release from the saved composition. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string; appId: string }> }) {
  try {
    const auth = await requireAppAuthor(req); if ("response" in auth) return auth.response;
    const denied = enforceRequestPolicy(req, { key: "apps:release-notes", userId: auth.user.id, maxRequests: 20, windowMs: 60_000 });
    if (denied) return denied;
    const { id, appId } = await params;
    return NextResponse.json(await draftAppReleaseNotes(auth.supabase, id, appId, await req.json()));
  } catch (error) { return toReleaseErrorResponse(error); }
}
