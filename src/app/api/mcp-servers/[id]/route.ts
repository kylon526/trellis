import { NextResponse } from "next/server";
import { toCapabilityErrorResponse } from "@/src/features/capabilities/api";
import {
  deleteMcpServerById,
  getMcpServerById,
} from "@/src/features/capabilities/mcp-servers";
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
    const server = await getMcpServerById(id, projectId, auth.supabase);
    return NextResponse.json({ server });
  } catch (error: unknown) {
    return toCapabilityErrorResponse(error);
  }
}

export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireAuthenticatedSupabase();
    if ("response" in auth) return auth.response;

    const { id } = await params;
    const projectId = new URL(req.url).searchParams.get("projectId") ?? "";
    await deleteMcpServerById(id, projectId, auth.supabase);
    await safeLogActivity(auth.supabase, {
      actorId: auth.user.id,
      actorType: "user",
      projectId,
      entityType: "mcp_server",
      entityId: id,
      action: "deleted",
      requestId: getRequestId(req),
    });
    return NextResponse.json({ success: true });
  } catch (error: unknown) {
    return toCapabilityErrorResponse(error);
  }
}
