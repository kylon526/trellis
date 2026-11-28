import { NextResponse } from "next/server";
import { toReleaseErrorResponse } from "@/src/features/authoring/releases";
import { requireAppAuthor } from "@/src/features/apps/author-auth";
import { cancelAppReleaseRetirement, retireAppRelease } from "@/src/features/apps/lifecycle";
type Context = { params: Promise<{ id: string; appId: string; releaseId: string }> };
/** Starts retirement: immediately without active production keys, otherwise at a required future deadline. */
export async function POST(req: Request, { params }: Context) {
  try {
    const auth = await requireAppAuthor(req); if ("response" in auth) return auth.response;
    const { id, appId, releaseId } = await params;
    return NextResponse.json({ lifecycle: await retireAppRelease(auth.supabase, auth.user.id, id, appId, releaseId, await req.json().catch(() => undefined)) });
  } catch (error) { return toReleaseErrorResponse(error); }
}
/** Cancels a retirement that has not completed. */
export async function DELETE(req: Request, { params }: Context) {
  try {
    const auth = await requireAppAuthor(req); if ("response" in auth) return auth.response;
    const { id, appId, releaseId } = await params;
    return NextResponse.json({ lifecycle: await cancelAppReleaseRetirement(auth.supabase, auth.user.id, id, appId, releaseId) });
  } catch (error) { return toReleaseErrorResponse(error); }
}
