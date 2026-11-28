import { NextResponse } from "next/server";
import { toReleaseErrorResponse, assertReleaseUuid, ReleaseError } from "@/src/features/authoring/releases";
import { requireAppAuthor } from "@/src/features/apps/author-auth";
import { createApp } from "@/src/features/apps/service";
import type { AppListItem } from "@/src/features/apps/types";

type Context = { params: Promise<{ id: string }> };
export async function GET(req: Request, { params }: Context) {
  try {
    const auth = await requireAppAuthor(req);
    if ("response" in auth) return auth.response;
    const { id } = await params;
    assertReleaseUuid(id);
    const [apps, releases] = await Promise.all([
      auth.supabase.from("apps").select("*").eq("project_id", id).order("name"),
      auth.supabase.from("app_releases").select("app_id,version,source_composition_revision").eq("project_id", id).order("version", { ascending: false }),
    ]);
    if (apps.error || releases.error) throw new ReleaseError("INTERNAL_ERROR", 500, "Could not load Apps.");
    // Rows arrive newest first, so the first release seen for each App is its latest.
    const latest = new Map<string, AppListItem["latest_release"]>();
    for (const { app_id, version, source_composition_revision } of releases.data) {
      if (!latest.has(app_id)) latest.set(app_id, { version, source_composition_revision });
    }
    const items: AppListItem[] = apps.data.map(app => ({ ...app, latest_release: latest.get(app.id) ?? null }));
    return NextResponse.json({ apps: items });
  } catch (error) { return toReleaseErrorResponse(error); }
}
export async function POST(req: Request, { params }: Context) {
  try {
    const auth = await requireAppAuthor(req);
    if ("response" in auth) return auth.response;
    return NextResponse.json(await createApp(auth.user.id, (await params).id, await req.json()), { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (error) { return toReleaseErrorResponse(error); }
}
