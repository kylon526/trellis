import { NextResponse } from "next/server";
import { createDefaultModelConfig, ModelConfigError, normalizeSkillReleaseBindings, SkillReleaseBindingError } from "@/src/features/authoring";
import { normalizeTags, TagValidationError } from "@/src/features/resources/tags";
import { isMissingResourceReferenceError } from "@/src/features/resources/server";
import { randomUUID } from "crypto";
import {
  getActivityGroupId,
  getRequestId,
  safeLogActivity,
} from "@/src/infrastructure/activity-log";
import { requireAuthenticatedSupabase } from "@/src/infrastructure/supabase/route-auth";

function getErrorMessage(error: unknown) {
  return isMissingResourceReferenceError(error) || error instanceof Error ? error.message : "Unknown error";
}

export async function GET(req: Request) {
  try {
    const auth = await requireAuthenticatedSupabase();
    if ("response" in auth) return auth.response;

    const { supabase } = auth;
    const { searchParams } = new URL(req.url);
    const projectId = searchParams.get("projectId");

    if (!projectId) {
      return NextResponse.json(
        { error: "projectId is required" },
        { status: 400 }
      );
    }

    const [{ data, error }, releases] = await Promise.all([
      supabase
        .from("agents")
        .select("*")
        .eq("project_id", projectId)
        .order("created_at", { ascending: false }),
      supabase
        .from("agent_releases")
        .select("agent_id, version, source_revision")
        .eq("project_id", projectId)
        .order("version", { ascending: false }),
    ]);

    if (error) throw error;
    if (releases.error) throw releases.error;
    // Rows arrive newest first, so the first release seen for each Agent is its latest.
    const latestReleases = new Map<string, { version: number; source_revision: number }>();
    for (const { agent_id, version, source_revision } of releases.data) {
      if (!latestReleases.has(agent_id)) latestReleases.set(agent_id, { version, source_revision });
    }
    return NextResponse.json({
      agents: data.map(agent => ({ ...agent, latest_release: latestReleases.get(agent.id) ?? null })),
    });
  } catch (error) {
    return NextResponse.json(
      { error: getErrorMessage(error) },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  try {
    const auth = await requireAuthenticatedSupabase();
    if ("response" in auth) return auth.response;

    const { supabase, user } = auth;
    const agent = await req.json();
    const normalizedId =
      typeof agent.id === "string" && agent.id.trim().length > 0
        ? agent.id.trim()
        : randomUUID();
    const normalizedProjectId =
      typeof agent.project_id === "string" ? agent.project_id.trim() : "";

    if (!normalizedProjectId) {
      return NextResponse.json(
        { error: "project_id is required to save an agent." },
        { status: 400 }
      );
    }

    const payload = {
      ...agent,
      id: normalizedId,
      project_id: normalizedProjectId,
      tags: normalizeTags(agent.tags),
      model: agent.model == null ? null : createDefaultModelConfig(agent.model),
      skill_releases: normalizeSkillReleaseBindings(agent.skill_releases ?? [], agent.skills ?? []),
      skills: [...new Set<string>((agent.skills ?? []).map((id: string) => id.toLowerCase()))],
    };

    const { data, error } = await supabase
      .from("agents")
      .insert(payload)
      .select()
      .single();

    if (error) {
      if (error.code === "23505") {
        return NextResponse.json(
          { error: "An agent with this id already exists." },
          { status: 409 }
        );
      }

      throw error;
    }
    await safeLogActivity(supabase, {
      actorId: user.id,
      actorType: "user",
      projectId: data.project_id,
      entityType: "agent",
      entityId: data.id,
      action: "created",
      requestId: getRequestId(req),
      activityGroupId: getActivityGroupId(req),
      summary: { name: data.name },
    });
    return NextResponse.json({ success: true, agent: data });
  } catch (error) {
    return NextResponse.json(
      { error: error && typeof error === "object" && "code" in error && error.code === "23503" ? "Skill releases must belong to the attached Skills in this Project." : getErrorMessage(error) },
      { status: error instanceof SkillReleaseBindingError || error instanceof ModelConfigError || error instanceof TagValidationError || isMissingResourceReferenceError(error) || (error && typeof error === "object" && "code" in error && error.code === "23503") ? 400 : 500 }
    );
  }
}
