import { NextResponse } from "next/server";
import { toCapabilityErrorResponse } from "@/src/features/capabilities/api";
import { getMcpServerConfigById } from "@/src/features/capabilities/mcp-servers";
import { McpClient } from "@/src/infrastructure/mcp/McpClient";
import { resolveMcpCredentials } from "@/src/infrastructure/mcp/credentials";
import { getRequestId, safeLogActivity } from "@/src/infrastructure/activity-log";
import { requireAuthenticatedSupabase } from "@/src/infrastructure/supabase/route-auth";

export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireAuthenticatedSupabase();
    if ("response" in auth) return auth.response;

    const { id } = await params;
    const projectId = new URL(req.url).searchParams.get("projectId") ?? "";
    const server = await getMcpServerConfigById(id, projectId, auth.supabase);
    const client = new McpClient(server, {}, undefined, () => resolveMcpCredentials(id, projectId));
    const result = await client.listTools();

    if (!result.success) {
      await safeLogActivity(auth.supabase, {
        actorId: auth.user.id,
        actorType: "user",
        projectId,
        entityType: "mcp_server",
        entityId: id,
        action: "mcp.request.failed",
        status: "failed",
        requestId: getRequestId(req),
        error: { message: result.error },
      });
      return NextResponse.json(
        { error: result.error },
        { status: 502 }
      );
    }

    return NextResponse.json({ tools: result.data });
  } catch (error: unknown) {
    return toCapabilityErrorResponse(error);
  }
}
