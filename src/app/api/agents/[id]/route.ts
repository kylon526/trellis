import { NextResponse } from "next/server";
import { createDefaultModelConfig, ModelConfigError, normalizeSkillReleaseBindings, SkillReleaseBindingError, type SkillReleaseBinding } from "@/src/features/authoring";
import { ResourceDeletionError } from "@/src/features/resources/errors";
import { normalizeTags, TagValidationError } from "@/src/features/resources/tags";
import { isMissingResourceReferenceError } from "@/src/features/resources/server";
import {
  getActivityGroupId,
  getRequestId,
  safeLogActivity,
  summarizeChanges,
} from "@/src/infrastructure/activity-log";
import { requireAuthenticatedSupabase } from "@/src/infrastructure/supabase/route-auth";

function getErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireAuthenticatedSupabase();
    if ("response" in auth) return auth.response;

    const { supabase } = auth;
    const { id } = await params;
    const projectId = new URL(req.url).searchParams.get("projectId");
    if (!projectId)
      return NextResponse.json({ error: "Missing projectId" }, { status: 400 });

    const { data, error } = await supabase
      .from("agents")
      .select("*")
      .eq("id", id)
      .eq("project_id", projectId) // Secure by project
      .maybeSingle();

    if (error) throw error;
    if (!data) {
      return NextResponse.json({ error: "Agent not found" }, { status: 404 });
    }
    return NextResponse.json({ agent: data });
  } catch (error: unknown) {
    return NextResponse.json(
      { error: getErrorMessage(error) },
      { status: 500 }
    );
  }
}

export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireAuthenticatedSupabase();
    if ("response" in auth) return auth.response;

    const { supabase, user } = auth;
    const { id } = await params;
    const projectId = new URL(req.url).searchParams.get("projectId");
    if (!projectId)
      return NextResponse.json({ error: "Missing projectId" }, { status: 400 });

    const { data: agent, error: agentError } = await supabase
      .from("agents")
      .select("id")
      .eq("id", id)
      .eq("project_id", projectId)
      .maybeSingle();
    if (agentError) throw agentError;
    if (!agent) {
      return NextResponse.json({ error: "Agent not found" }, { status: 404 });
    }

    const { data, error } = await supabase
      .from("agents")
      .delete()
      .eq("id", id)
      .eq("project_id", projectId)
      .select("id")
      .maybeSingle();

    if (error) {
      if (error.code === "23503") throw new ResourceDeletionError(409, "Retained Agent releases protect this Agent from deletion.");
      throw error;
    }
    if (!data) {
      return NextResponse.json({ error: "Agent not found" }, { status: 404 });
    }
    await safeLogActivity(supabase, {
      actorId: user.id,
      actorType: "user",
      projectId,
      entityType: "agent",
      entityId: id,
      action: "deleted",
      requestId: getRequestId(req),
      activityGroupId: getActivityGroupId(req),
    });
    return NextResponse.json({ success: true });
  } catch (error: unknown) {
    if (error instanceof ResourceDeletionError) return NextResponse.json({ error: error.message }, { status: error.status });
    return NextResponse.json(
      { error: getErrorMessage(error) },
      { status: 500 }
    );
  }
}

export async function PUT(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireAuthenticatedSupabase();
    if ("response" in auth) return auth.response;

    const { supabase, user } = auth;
    const { id } = await params;
    const body = await req.json();
    const projectId = new URL(req.url).searchParams.get("projectId");
    if (!projectId)
      return NextResponse.json({ error: "Missing projectId" }, { status: 400 });

    const { name, description, system_prompt, skills } = body;
    const { data: existingAgent, error: existingAgentError } = await supabase
      .from("agents")
      .select("id, name, description, system_prompt, skills, tags, model, skill_releases")
      .eq("id", id)
      .eq("project_id", projectId)
      .maybeSingle();

    if (existingAgentError) throw existingAgentError;
    if (!existingAgent) {
      return NextResponse.json({ error: "Agent not found" }, { status: 404 });
    }

    let selectedSkillIds: string[] | undefined;
    if (skills !== undefined) {
      const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
      if (!Array.isArray(skills) || skills.some(value => typeof value !== "string" || !uuidPattern.test(value))) {
        return NextResponse.json({ error: "Skills must be an array of Skill IDs." }, { status: 400 });
      }
      selectedSkillIds = [...new Set<string>(skills.map(value => value.toLowerCase()))];
      if (selectedSkillIds.length > 0) {
        const { data: projectSkills, error: skillsError } = await supabase
          .from("skills")
          .select("id")
          .eq("project_id", projectId)
          .in("id", selectedSkillIds);
        if (skillsError) throw skillsError;
        if (projectSkills?.length !== selectedSkillIds.length) {
          return NextResponse.json(
            { error: "Selected Skills must be available in the current project. Remove unavailable Skills and try again." },
            { status: 400 }
          );
        }
      }
    }

    const effectiveSkillIds = selectedSkillIds ?? existingAgent.skills ?? [];
    const releaseBindings = body.skill_releases !== undefined
      ? normalizeSkillReleaseBindings(body.skill_releases, effectiveSkillIds)
      : selectedSkillIds !== undefined
        ? normalizeSkillReleaseBindings((existingAgent.skill_releases as SkillReleaseBinding[]).filter(binding => effectiveSkillIds.includes(binding.skill_id)), effectiveSkillIds)
        : undefined;
    const { data, error } = await supabase
      .from("agents")
      .update({
        name,
        description,
        system_prompt,
        skills: selectedSkillIds,
        ...(body.tags !== undefined ? { tags: normalizeTags(body.tags) } : {}),
        ...(body.model !== undefined ? { model: body.model === null ? null : createDefaultModelConfig(body.model) } : {}),
        skill_releases: releaseBindings,
        updated_at: new Date().toISOString(),
      })
      .eq("id", id)
      .eq("project_id", projectId) // Secure by project
      .select()
      .maybeSingle();

    if (error) throw error;
    if (!data) {
      return NextResponse.json({ error: "Agent not found" }, { status: 404 });
    }

    await safeLogActivity(supabase, {
      actorId: user.id,
      actorType: "user",
      projectId,
      entityType: "agent",
      entityId: id,
      action: "updated",
      requestId: getRequestId(req),
      activityGroupId: getActivityGroupId(req),
      summary: summarizeChanges(existingAgent, data),
    });
    return NextResponse.json({ success: true, agent: data });
  } catch (error: unknown) {
    console.error("Failed to update agent:", error);
    return NextResponse.json(
      { error: error && typeof error === "object" && "code" in error && error.code === "23503" ? "Skill releases must belong to the attached Skills in this Project." : isMissingResourceReferenceError(error) ? error.message : getErrorMessage(error) },
      { status: error instanceof SkillReleaseBindingError || error instanceof ModelConfigError || error instanceof TagValidationError || isMissingResourceReferenceError(error) || (error && typeof error === "object" && "code" in error && error.code === "23503") ? 400 : 500 }
    );
  }
}
