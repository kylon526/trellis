import { NextResponse } from "next/server";
import { toReleaseErrorResponse } from "@/src/features/authoring/releases";
import { requireAppAuthor } from "@/src/features/apps/author-auth";
import { revokeAppKey } from "@/src/features/apps/keys";
export async function DELETE(req: Request, { params }: { params: Promise<{ id: string; appId: string; keyId: string }> }) {
  try {
    const auth = await requireAppAuthor(req); if ("response" in auth) return auth.response;
    const { id, appId, keyId } = await params;
    return NextResponse.json(await revokeAppKey(auth.user.id, id, appId, keyId));
  } catch (error) { return toReleaseErrorResponse(error); }
}
