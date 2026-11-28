import { NextResponse } from "next/server";
import { toReleaseErrorResponse } from "@/src/features/authoring/releases";
import { requireAppAuthor } from "@/src/features/apps/author-auth";
import { getApp, updateApp } from "@/src/features/apps/service";

type Context = { params: Promise<{ id: string; appId: string }> };
export async function GET(req: Request, { params }: Context) {
  try {
    const auth = await requireAppAuthor(req);
    if ("response" in auth) return auth.response;
    const { id, appId } = await params;
    return NextResponse.json({ app: await getApp(auth.supabase, id, appId) });
  } catch (error) { return toReleaseErrorResponse(error); }
}
export async function PATCH(req: Request, { params }: Context) {
  try {
    const auth = await requireAppAuthor(req);
    if ("response" in auth) return auth.response;
    const { id, appId } = await params;
    return NextResponse.json({ app: await updateApp(auth.user.id, id, appId, await req.json()) });
  } catch (error) { return toReleaseErrorResponse(error); }
}
