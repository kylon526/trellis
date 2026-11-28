import { NextResponse } from "next/server";
import { requireAuthenticatedSupabase } from "@/src/infrastructure/supabase/route-auth";
import { loadResourceRelationships } from "@/src/features/resources/server";

export async function GET(req: Request) {
  const auth = await requireAuthenticatedSupabase();
  if ("response" in auth) return auth.response;
  const query = new URL(req.url).searchParams;
  const projectId = query.get("projectId");
  const id = query.get("id");
  const kind = query.get("kind");
  if (!projectId || !id || (kind !== "skill" && kind !== "mcp-server")) {
    return NextResponse.json({ error: "projectId, id, and a valid resource kind are required." }, { status: 400 });
  }
  try {
    const relationships = await loadResourceRelationships(auth.supabase, projectId, kind, id);
    if (!relationships) return NextResponse.json({ error: "Resource not found." }, { status: 404 });
    return NextResponse.json({ relationships });
  } catch {
    return NextResponse.json({ error: "Could not load resource relationships." }, { status: 500 });
  }
}
