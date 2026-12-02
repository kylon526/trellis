import { NextResponse } from "next/server";
import {
  getRequestId,
  safeLogActivity,
} from "@/src/infrastructure/activity-log";
import { requireAuthenticatedSupabase } from "@/src/infrastructure/supabase/route-auth";

export async function GET(req: Request) {
  console.log("GET /api/projects called");
  try {
    const auth = await requireAuthenticatedSupabase(true);
    console.log("Auth result:", auth);
    if ("response" in auth) return auth.response;

    const { supabase } = auth;
    const { searchParams } = new URL(req.url);
    const organizationId = searchParams.get("organizationId");
    let query = supabase.from("projects").select("*").order("name", {
      ascending: true,
    });

    if (organizationId) {
      query = query.eq("organization_id", organizationId);
    }

    const { data, error } = await query;

    if (error) throw error;
    return NextResponse.json({ projects: data });
  } catch (error: unknown) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Unknown error" },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  try {
    const auth = await requireAuthenticatedSupabase(true);
    if ("response" in auth) return auth.response;

    const { supabase, user } = auth;
    const project = await req.json();
    const normalizedName =
      typeof project.name === "string" ? project.name.trim() : "";
    const normalizedOrganizationId =
      typeof project.organization_id === "string"
        ? project.organization_id.trim()
        : "";

    if (!normalizedName) {
      return NextResponse.json(
        { error: "Project name is required." },
        { status: 400 }
      );
    }

    if (!normalizedOrganizationId) {
      return NextResponse.json(
        { error: "organization_id is required." },
        { status: 400 }
      );
    }

    const { data, error } = await supabase
      .from("projects")
      .insert([
        {
          name: normalizedName,
          description:
            typeof project.description === "string"
              ? project.description.trim()
              : null,
          organization_id: normalizedOrganizationId,
        },
      ])
      .select()
      .single();

    if (error) throw error;
    await safeLogActivity(supabase, {
      actorId: user.id,
      actorType: "user",
      projectId: data.id,
      entityType: "project",
      entityId: data.id,
      action: "created",
      requestId: getRequestId(req),
      summary: { name: data.name, organization_id: data.organization_id },
    });
    return NextResponse.json({ success: true, project: data });
  } catch (error: unknown) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Unknown error" },
      { status: 500 }
    );
  }
}
