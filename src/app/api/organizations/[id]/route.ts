import { NextResponse } from "next/server";
import {
  getRequestId,
  safeLogActivity,
  summarizeChanges,
} from "@/src/infrastructure/activity-log";
import { requireAuthenticatedSupabase } from "@/src/infrastructure/supabase/route-auth";
import {
  deleteOrganizationHierarchy,
  getOrganizationDeletePreview,
  HierarchyDeleteError,
} from "@/src/features/platform";

function getErrorResponse(error: unknown) {
  return NextResponse.json(
    { error: error instanceof Error ? error.message : "Unknown error" },
    { status: error instanceof HierarchyDeleteError ? error.status : 500 }
  );
}

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireAuthenticatedSupabase();
    if ("response" in auth) return auth.response;

    const { supabase } = auth;
    const { id } = await params;
    const { data, error } = await supabase
      .from("organizations")
      .select("id, name, description, created_at")
      .eq("id", id)
      .maybeSingle();

    if (error) throw error;
    if (!data) {
      return NextResponse.json(
        { error: "Organization not found." },
        { status: 404 }
      );
    }

    const deletePreview = await getOrganizationDeletePreview(id, supabase);
    return NextResponse.json({ organization: data, deletePreview });
  } catch (error: unknown) {
    return getErrorResponse(error);
  }
}

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireAuthenticatedSupabase();
    if ("response" in auth) return auth.response;

    const { supabase, user } = auth;
    const { id } = await params;
    const { name, description } = await req.json();
    const normalizedName = typeof name === "string" ? name.trim() : "";

    if (!normalizedName) {
      return NextResponse.json(
        { error: "Organization name is required." },
        { status: 400 }
      );
    }

    const { data: existing, error: existingError } = await supabase
      .from("organizations")
      .select("id, name, description")
      .eq("id", id)
      .maybeSingle();

    if (existingError) throw existingError;

    const { data, error } = await supabase
      .from("organizations")
      .update({
        name: normalizedName,
        description:
          typeof description === "string" ? description.trim() : null,
      })
      .eq("id", id)
      .select()
      .single();

    if (error) throw error;
    await safeLogActivity(supabase, {
      actorId: user.id,
      actorType: "user",
      entityType: "organization",
      entityId: id,
      action: "updated",
      requestId: getRequestId(req),
      summary: summarizeChanges(existing, data),
    });
    return NextResponse.json({ success: true, organization: data });
  } catch (error: unknown) {
    return getErrorResponse(error);
  }
}

export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireAuthenticatedSupabase();
    if ("response" in auth) return auth.response;

    const { supabase, user } = auth;
    const { id } = await params;
    await safeLogActivity(supabase, {
      actorId: user.id,
      actorType: "user",
      entityType: "organization",
      entityId: id,
      action: "cascade_delete_started",
    });
    const deletePreview = await deleteOrganizationHierarchy(id, supabase);
    await safeLogActivity(supabase, {
      actorId: user.id,
      actorType: "user",
      entityType: "organization",
      entityId: id,
      action: "cascade_delete_completed",
      summary: {
        name: deletePreview.entityName,
        impact: deletePreview.impact,
      },
    });
    return NextResponse.json({ success: true, deletePreview });
  } catch (error: unknown) {
    return getErrorResponse(error);
  }
}
