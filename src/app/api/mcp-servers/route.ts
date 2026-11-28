import { NextResponse } from "next/server";
import { toCapabilityErrorResponse } from "@/src/features/capabilities/api";
import {
  listMcpServers,
  saveMcpServer,
} from "@/src/features/capabilities/mcp-servers";
import { getRequestId, safeLogActivity } from "@/src/infrastructure/activity-log";
import { requireAuthenticatedSupabase } from "@/src/infrastructure/supabase/route-auth";

export async function GET(req: Request) {
  try {
    const auth = await requireAuthenticatedSupabase();
    if ("response" in auth) return auth.response;

    const projectId = new URL(req.url).searchParams.get("projectId") ?? "";
    const servers = await listMcpServers(projectId, auth.supabase);
    return NextResponse.json({ servers });
  } catch (error: unknown) {
    return toCapabilityErrorResponse(error);
  }
}

export async function POST(req: Request) {
  try {
    const auth = await requireAuthenticatedSupabase();
    if ("response" in auth) return auth.response;

    const payload = await req.json();
    const projectId =
      typeof payload.project_id === "string" ? payload.project_id.trim() : "";
    const serverId = typeof payload.id === "string" ? payload.id.trim() : "";
    const existingServer = serverId
      ? await auth.supabase
          .from("mcp_servers")
          .select("id")
          .eq("id", serverId)
          .eq("project_id", projectId)
          .maybeSingle()
      : null;
    const server = await saveMcpServer(payload, auth.supabase);
    await safeLogActivity(auth.supabase, {
      actorId: auth.user.id,
      actorType: "user",
      projectId: server.project_id,
      entityType: "mcp_server",
      entityId: server.id,
      action: existingServer?.data ? "updated" : "created",
      requestId: getRequestId(req),
      summary: {
        name: server.name,
        auth_type: server.auth_type,
        has_auth_token: server.has_auth_token,
      },
    });
    return NextResponse.json({ success: true, server });
  } catch (error: unknown) {
    return toCapabilityErrorResponse(error);
  }
}
