import { ModelConfigError } from "@/src/features/authoring";
import { normalizeTags, TagValidationError } from "@/src/features/resources/tags";
import { assertResourceDeletable, isMissingResourceReferenceError, throwResourceDeletionConflict } from "@/src/features/resources/server";
import { ResourceDeletionError } from "@/src/features/resources/errors";
import { NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  DataConnectionValidationError,
  generateManifest,
  GraphValidationError,
  ImmutableInputValidationError,
} from "@/src/features/execution/skills";
import {
  createDefaultModelConfig,
  normalizeSkillName,
  sanitizeSkillConfigForResponse,
  sanitizeSkillName,
} from "@/src/features/authoring";
import {
  getActivityGroupId,
  getRequestId,
  safeLogActivity,
  summarizeChanges,
} from "@/src/infrastructure/activity-log";
import { requireAuthenticatedSupabase } from "@/src/infrastructure/supabase/route-auth";

function getErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : "Unexpected error";
}

async function ensureUniqueSkillName(
  projectId: string,
  skillId: string,
  name: string,
  supabase: SupabaseClient
) {
  const { data: existingSkills, error } = await supabase
    .from("skills")
    .select("id, name")
    .eq("project_id", projectId)
    .neq("id", skillId)
    .ilike("name", name);

  if (error) throw error;
  if (
    (existingSkills || []).some(
      (skill) => normalizeSkillName(skill.name || "") === normalizeSkillName(name)
    )
  ) {
    return NextResponse.json(
      { error: `A skill named "${name}" already exists in this project.` },
      { status: 409 }
    );
  }

  return null;
}

async function updateSkillNameOnly(
  projectId: string,
  skillId: string,
  rawName: unknown,
  supabase: SupabaseClient
) {
  if (typeof rawName !== "string") {
    return NextResponse.json(
      { error: "Skill name is required." },
      { status: 400 }
    );
  }

  const name = sanitizeSkillName(rawName);
  if (!name) {
    return NextResponse.json(
      { error: "Skill name is required." },
      { status: 400 }
    );
  }

  const duplicateNameResponse = await ensureUniqueSkillName(
    projectId,
    skillId,
    name,
    supabase
  );
  if (duplicateNameResponse) return duplicateNameResponse;

  const { data, error } = await supabase
    .from("skills")
    .update({
      name,
      updated_at: new Date().toISOString(),
    })
    .eq("id", skillId)
    .eq("project_id", projectId)
    .select()
    .maybeSingle();

  if (error) {
    if (error.code === "23505") {
      return NextResponse.json(
        { error: `A skill named "${name}" already exists in this project.` },
        { status: 409 }
      );
    }
    throw error;
  }

  if (!data) {
    return NextResponse.json({ error: "Skill not found" }, { status: 404 });
  }

  return NextResponse.json({
    success: true,
    skill: sanitizeSkillConfigForResponse(data),
  });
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
    const url = new URL(req.url);
    const projectId = url.searchParams.get("projectId");
    if (!projectId) {
      return NextResponse.json(
        { error: "Missing required query param: projectId" },
        { status: 400 }
      );
    }

    const { data, error } = await supabase
      .from("skills")
      .select("*")
      .eq("id", id)
      .eq("project_id", projectId)
      .single();

    if (error) {
      if (error.code === "PGRST116") {
        return NextResponse.json({ error: "Skill not found" }, { status: 404 });
      }
      throw error;
    }
    return NextResponse.json({
      skill: sanitizeSkillConfigForResponse(data),
    });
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
    const url = new URL(req.url);
    const projectId = url.searchParams.get("projectId");

    if (!projectId)
      return NextResponse.json({ error: "Missing projectId" }, { status: 400 });

    await assertResourceDeletable(supabase, projectId, "skill", id);

    const { data, error } = await supabase
      .from("skills")
      .delete()
      .eq("id", id)
      .eq("project_id", projectId)
      .select("id")
      .maybeSingle();

    if (error) {
      throwResourceDeletionConflict(error, projectId, "agents");
      throw error;
    }
    if (!data) {
      return NextResponse.json({ error: "Skill not found" }, { status: 404 });
    }
    await safeLogActivity(supabase, {
      actorId: user.id,
      actorType: "user",
      projectId,
      entityType: "skill",
      entityId: id,
      action: "deleted",
      requestId: getRequestId(req),
      activityGroupId: getActivityGroupId(req),
    });
    return NextResponse.json({ success: true });
  } catch (error: unknown) {
    if (error instanceof ResourceDeletionError) {
      return NextResponse.json({ error: error.message, consumers: error.consumers, assignedAgents: error.consumers }, { status: error.status });
    }
    return NextResponse.json(
      { error: getErrorMessage(error) },
      { status: 500 }
    );
  }
}

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireAuthenticatedSupabase();
    if ("response" in auth) return auth.response;

    const { supabase } = auth;
    const { id } = await params;
    const body = (await req.json()) as Record<string, unknown>;
    const url = new URL(req.url);
    const projectId = url.searchParams.get("projectId");

    if (!projectId) {
      return NextResponse.json({ error: "Missing projectId" }, { status: 400 });
    }

    return updateSkillNameOnly(projectId, id, body.name, supabase);
  } catch (error: unknown) {
    console.error("Skill Patch Error:", error);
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
    const url = new URL(req.url);
    const projectId = url.searchParams.get("projectId");

    if (!projectId) {
      return NextResponse.json({ error: "Missing projectId" }, { status: 400 });
    }

    if (url.searchParams.get("renameOnly") === "1") {
      return updateSkillNameOnly(projectId, id, body.name, supabase);
    }

    // 1. Fetch the EXISTING skill record to get current model/settings
    const { data: existingSkill, error: fetchError } = await supabase
      .from("skills")
      .select("*")
      .eq("id", id)
      .eq("project_id", projectId)
      .single();

    if (fetchError || !existingSkill) {
      return NextResponse.json({ error: "Skill not found" }, { status: 404 });
    }

    // 2. Merge updates into a complete config object for the compiler
    // This ensures 'model', 'mcp_servers', etc., are not undefined
    const updatedConfig = {
      ...existingSkill,
      ...body, // Overwrites name, description, orchestration, etc.
    };
    updatedConfig.name = sanitizeSkillName(
      typeof updatedConfig.name === "string" ? updatedConfig.name : ""
    );
    updatedConfig.description =
      typeof updatedConfig.description === "string"
        ? updatedConfig.description.trim()
        : "";
    updatedConfig.model = createDefaultModelConfig(updatedConfig.model || {});

    if (!updatedConfig.name) {
      return NextResponse.json(
        { error: "Skill name is required." },
        { status: 400 }
      );
    }

    const duplicateNameResponse = await ensureUniqueSkillName(
      projectId,
      id,
      updatedConfig.name,
      supabase
    );
    if (duplicateNameResponse) return duplicateNameResponse;

    // 3. Fetch latest dependencies to re-compile the manifest
    const serversRes = await supabase.from("mcp_servers").select("*").eq("project_id", projectId);
    if (serversRes.error) throw serversRes.error;

    // 4. Generate the compiled manifest using the fully merged config
    const compiledManifest = generateManifest(
      updatedConfig,
      serversRes.data || []
    );

    // 5. Update the database
    const { data, error } = await supabase
      .from("skills")
      .update({
        name: updatedConfig.name,
        description: updatedConfig.description,
        tags: normalizeTags(updatedConfig.tags),
        orchestration: updatedConfig.orchestration,
        model: updatedConfig.model,
        mcp_servers: updatedConfig.mcp_servers,
        state_schema: updatedConfig.state_schema,
        system_prompt: updatedConfig.system_prompt,
        persistence: updatedConfig.persistence,
        compiled_manifest: compiledManifest,
        updated_at: new Date().toISOString(),
      })
      .eq("id", id)
      .eq("project_id", projectId)
      .select()
      .single();

    if (error) {
      if (error.code === "23505") {
        return NextResponse.json(
          {
            error: `A skill named "${updatedConfig.name}" already exists in this project.`,
          },
          { status: 409 }
        );
      }
      throw error;
    }

    await safeLogActivity(supabase, {
      actorId: user.id,
      actorType: "user",
      projectId,
      entityType: "skill",
      entityId: id,
      action: "updated",
      requestId: getRequestId(req),
      activityGroupId: getActivityGroupId(req),
      summary: summarizeChanges(existingSkill, data),
    });

    return NextResponse.json({
      success: true,
      skill: sanitizeSkillConfigForResponse(data),
    });
  } catch (error: unknown) {
    console.error("Skill Update Error:", error);
    return NextResponse.json(
      { error: isMissingResourceReferenceError(error) ? error.message : getErrorMessage(error) },
      {
        status:
          isMissingResourceReferenceError(error) ||
          error instanceof ModelConfigError ||
          error instanceof TagValidationError ||
          error instanceof ImmutableInputValidationError ||
          error instanceof GraphValidationError ||
          error instanceof DataConnectionValidationError
            ? 400
            : 500,
      }
    );
  }
}
