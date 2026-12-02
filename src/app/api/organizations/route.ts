import { NextResponse } from "next/server";
import { getRequestId, safeLogActivity } from "@/src/infrastructure/activity-log";
import { requireAuthenticatedSupabase } from "@/src/infrastructure/supabase/route-auth";

export async function GET() {
  try {
    const auth = await requireAuthenticatedSupabase(true);
    if ("response" in auth) return auth.response;

    const { supabase } = auth;
    const { data, error } = await supabase
      .from("organizations")
      .select("id, name, description, created_at")
      .order("name", { ascending: true });

    if (error) throw error;
    return NextResponse.json({ organizations: data });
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
    const organization = await req.json();
    const normalizedName =
      typeof organization.name === "string" ? organization.name.trim() : "";

    if (!normalizedName) {
      return NextResponse.json(
        { error: "Organization name is required." },
        { status: 400 }
      );
    }

    const { data, error } = await supabase
      .from("organizations")
      .insert([
        {
          name: normalizedName,
          owner_user_id: user.id,
          description:
            typeof organization.description === "string"
              ? organization.description.trim()
              : null,
        },
      ])
      .select()
      .single();

    if (error) throw error;
    await safeLogActivity(supabase, {
      actorId: user.id,
      actorType: "user",
      entityType: "organization",
      entityId: data.id,
      action: "created",
      requestId: getRequestId(req),
      summary: { name: data.name },
    });
    return NextResponse.json({ success: true, organization: data });
  } catch (error: unknown) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Unknown error" },
      { status: 500 }
    );
  }
}
