import { NextResponse } from "next/server";
import { rotateMcpCredentials } from "@/src/features/capabilities/mcp-servers";
import { toCapabilityErrorResponse } from "@/src/features/capabilities/api";
import { requireAuthenticatedSupabase } from "@/src/infrastructure/supabase/route-auth";
import { getRequestId, safeLogActivity } from "@/src/infrastructure/activity-log";

export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const auth = await requireAuthenticatedSupabase();
    if ("response" in auth) return auth.response;
    const { id } = await params;
    const projectId = new URL(req.url).searchParams.get("projectId") ?? "";
    const result = await rotateMcpCredentials(id, projectId, await req.json(), auth.supabase);
    await safeLogActivity(auth.supabase, {
      actorId: auth.user.id, actorType: "user", projectId, entityType: "mcp_server", entityId: id,
      action: "credentials.rotated", requestId: getRequestId(req), summary: { generation: result.generation },
    });
    return NextResponse.json(result);
  } catch (error) { return toCapabilityErrorResponse(error); }
}
