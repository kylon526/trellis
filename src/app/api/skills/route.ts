import { ModelConfigError } from "@/src/features/authoring";
import { normalizeTags, TagValidationError } from "@/src/features/resources/tags";
import { isMissingResourceReferenceError } from "@/src/features/resources/server";
// src/app/api/skills/route.ts

import { NextResponse } from "next/server";
import { randomUUID } from "crypto";
import type { SkillConfig } from "@/src/features/authoring";
import {
  createDefaultModelConfig,
  createDefaultSkillOrchestration,
  getNextDefaultSkillName,
  isDefaultSkillName,
  normalizeSkillName,
  sanitizeSkillConfigForResponse,
  sanitizeSkillName,
} from "@/src/features/authoring";
import type { MCPServerConfig } from "@/src/features/capabilities";
import {
  DataConnectionValidationError,
  generateManifest,
  GraphValidationError,
  ImmutableInputValidationError,
} from "@/src/features/execution/skills";
import { requireAuthenticatedSupabase } from "@/src/infrastructure/supabase/route-auth";
import {
  getActivityGroupId,
  getRequestId,
  safeLogActivity,
} from "@/src/infrastructure/activity-log";

type AgentSkillUsage = {
  id: string;
  name: string;
  skills: string[] | null;
};

type SkillUsageReference = {
  id: string;
  name: string;
};

type LatestSkillRelease = { version: number; source_revision: number };

type SkillRow = {
  id: string;
  name: string;
  description: string;
  tags?: string[];
  model: SkillConfig["model"];
  state_schema: SkillConfig["state_schema"];
  orchestration: SkillConfig["orchestration"];
  created_at?: string;
  updated_at?: string;
  draft_revision?: number;
};

async function ensureUniqueSkillName(
  existingNames: string[],
  name: string
) {
  if (
    existingNames.some(
      (existingName) =>
        normalizeSkillName(existingName) === normalizeSkillName(name)
    )
  ) {
    return NextResponse.json(
      { error: `A skill named "${name}" already exists in this project.` },
      { status: 409 }
    );
  }

  return null;
}

export async function POST(req: Request) {
  try {
    const auth = await requireAuthenticatedSupabase();
    if ("response" in auth) return auth.response;

    const { supabase, user } = auth;
    const config: SkillConfig = await req.json();
    const normalizedId =
      typeof config.id === "string" && config.id.trim().length > 0
        ? config.id.trim()
        : randomUUID();
    const normalizedProjectId =
      typeof config.project_id === "string" ? config.project_id.trim() : "";
    const normalizedName = sanitizeSkillName(
      typeof config.name === "string" ? config.name : ""
    );
    const normalizedDescription =
      typeof config.description === "string" ? config.description.trim() : "";

    if (!normalizedProjectId) {
      return NextResponse.json(
        { error: "project_id is required to save a skill." },
        { status: 400 }
      );
    }

    if (!normalizedName) {
      return NextResponse.json(
        { error: "Skill name is required." },
        { status: 400 }
      );
    }

    // Fetch dependencies scoped to project
    const serversResponse = await supabase.from("mcp_servers").select("*").eq("project_id", normalizedProjectId);
    if (serversResponse.error) throw serversResponse.error;
    const { data: existingSkills, error: existingSkillsError } = await supabase
      .from("skills")
      .select("name")
      .eq("project_id", normalizedProjectId);

    if (existingSkillsError) throw existingSkillsError;

    const existingSkillNames = (existingSkills || []).map(
      (skill) => skill.name || ""
    );
    const hasRequestedNameConflict = existingSkillNames.some(
      (existingName) =>
        normalizeSkillName(existingName) === normalizeSkillName(normalizedName)
    );
    const resolvedName =
      hasRequestedNameConflict && isDefaultSkillName(normalizedName)
        ? getNextDefaultSkillName(existingSkillNames)
        : normalizedName;

    const duplicateNameResponse = await ensureUniqueSkillName(
      existingSkillNames,
      resolvedName
    );
    if (duplicateNameResponse) return duplicateNameResponse;

    const projectServers: MCPServerConfig[] = serversResponse.data || [];

    const payload: SkillConfig = {
      ...config,
      id: normalizedId,
      project_id: normalizedProjectId,
      name: resolvedName,
      description: normalizedDescription,
      model: createDefaultModelConfig(config.model),
      mcp_servers: config.mcp_servers || [],
      system_prompt: config.system_prompt || "",
      state_schema: config.state_schema || {},
      persistence: config.persistence || {
        checkpointer: "postgresSaver",
        ttl_seconds: 3600,
        store_ttl: 3600,
      },
      orchestration: config.orchestration &&
          Array.isArray(config.orchestration.nodes) &&
          config.orchestration.nodes.length > 0
          ? config.orchestration
          : createDefaultSkillOrchestration(),
    };

    const compiledManifest = generateManifest(
      payload,
      projectServers
    );

    const { data, error } = await supabase
      .from("skills")
      .insert({
        id: payload.id,
        project_id: payload.project_id,
        name: payload.name,
        description: payload.description,
        tags: normalizeTags(config.tags),
        model: payload.model,
        mcp_servers: payload.mcp_servers,
        system_prompt: payload.system_prompt,
        state_schema: payload.state_schema,
        persistence: payload.persistence,
        orchestration: payload.orchestration,
        compiled_manifest: compiledManifest,
      })
      .select()
      .single();

    if (error) {
      if (error.code === "23505") {
        const message =
          error.message?.includes("skills_project_name_unique_idx")
            ? `A skill named "${resolvedName}" already exists in this project.`
            : "A skill with this id already exists.";
        return NextResponse.json({ error: message }, { status: 409 });
      }

      throw error;
    }

    await safeLogActivity(supabase, {
      actorId: user.id,
      actorType: "user",
      projectId: data.project_id,
      entityType: "skill",
      entityId: data.id,
      action: "created",
      requestId: getRequestId(req),
      activityGroupId: getActivityGroupId(req),
      summary: { name: data.name },
    });

    return NextResponse.json({
      success: true,
      skill: sanitizeSkillConfigForResponse(data),
    });
  } catch (error: unknown) {
    console.error("Save Skill Error:", error);
    const message = isMissingResourceReferenceError(error) || error instanceof Error ? error.message : "Unknown error";
    return NextResponse.json(
      { error: message },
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

export async function GET(req: Request) {
  try {
    const auth = await requireAuthenticatedSupabase();
    if ("response" in auth) return auth.response;

    const { supabase } = auth;
    const url = new URL(req.url);
    const projectId = url.searchParams.get("projectId");
    if (!projectId)
      return NextResponse.json(
        { error: "projectId is required" },
        { status: 400 }
      );

    const query = supabase
      .from("skills")
      .select(
        "id, name, description, tags, model, state_schema, orchestration, created_at, updated_at, draft_revision"
      )
      .eq("project_id", projectId)
      .order("updated_at", { ascending: false });

    const [{ data, error }, releases] = await Promise.all([
      query,
      supabase
        .from("skill_releases")
        .select("skill_id, version, source_revision")
        .eq("project_id", projectId)
        .order("version", { ascending: false }),
    ]);
    if (error) throw error;
    if (releases.error) throw releases.error;

    // Rows arrive newest first, so the first release seen for each Skill is its latest.
    const latestReleases = new Map<string, LatestSkillRelease>();
    for (const { skill_id, version, source_revision } of releases.data) {
      if (!latestReleases.has(skill_id)) latestReleases.set(skill_id, { version, source_revision });
    }

    // --- UPDATED: Fetch agent IDs and Names ---
    const { data: agents } = await supabase
      .from("agents")
      .select("id, name, skills")
      .eq("project_id", projectId);

    const usedSkillIds = new Set<string>();
    const skillUsageMap: Record<string, SkillUsageReference[]> = {};

    if (agents) {
      (agents as AgentSkillUsage[]).forEach((agent) => {
        if (Array.isArray(agent.skills)) {
          agent.skills.forEach((id: string) => {
            usedSkillIds.add(id);
            if (!skillUsageMap[id]) skillUsageMap[id] = [];
            skillUsageMap[id].push({ id: agent.id, name: agent.name });
          });
        }
      });
    }

    const skills = (data as SkillRow[]).map((skill) => ({
      ...skill,
      in_use: usedSkillIds.has(skill.id),
      used_by: skillUsageMap[skill.id] || [],
      latest_release: latestReleases.get(skill.id) ?? null,
    }));

    return NextResponse.json({ skills });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Unknown error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
