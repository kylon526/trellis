import { NextResponse } from "next/server";
import { toCapabilityErrorResponse } from "@/src/features/capabilities/api";
import { checkMcpServerHealth } from "@/src/features/capabilities/mcp-servers";
import { requireAuthenticatedSupabase } from "@/src/infrastructure/supabase/route-auth";

export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireAuthenticatedSupabase();
    if ("response" in auth) return auth.response;

    const { id } = await params;
    const projectId = new URL(req.url).searchParams.get("projectId") ?? "";
    const status = await checkMcpServerHealth(id, projectId, auth.supabase);
    return NextResponse.json({ status });
  } catch (error: unknown) {
    return toCapabilityErrorResponse(error);
  }
}
