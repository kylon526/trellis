import { NextResponse } from "next/server";
import { assertReleaseUuid, ReleaseError, toReleaseErrorResponse } from "@/src/features/authoring/releases";
import { requireAppAuthor } from "@/src/features/apps/author-auth";
import { fetchAllPages } from "@/src/infrastructure/supabase/pagination";

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const auth = await requireAppAuthor(req);
    if ("response" in auth) return auth.response;
    const { id } = await params;
    assertReleaseUuid(id);
    const [skills, agents] = await Promise.all([
      fetchAllPages((from, to) => auth.supabase.from("skill_releases").select("id,skill_id,version,name:source_json->>name").eq("project_id", id)
        .order("version", { ascending: false }).order("id").range(from, to)),
      fetchAllPages((from, to) => auth.supabase.from("agent_releases").select("id,agent_id,version,name:snapshot_json->source->>name").eq("project_id", id)
        .order("version", { ascending: false }).order("id").range(from, to)),
    ]);
    if (!skills.data || !agents.data) throw new ReleaseError("INTERNAL_ERROR", 500, "Could not load released resources.");
    return NextResponse.json({ resources: [
      ...skills.data.map(row => ({ id: row.id, resource_id: row.skill_id, name: row.name, kind: "skill", version: row.version })),
      ...agents.data.map(row => ({ id: row.id, resource_id: row.agent_id, name: row.name, kind: "agent", version: row.version })),
    ] });
  } catch (error) { return toReleaseErrorResponse(error); }
}
