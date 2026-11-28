import { randomUUID } from "crypto";
import { createClient } from "@supabase/supabase-js";
import {
  getNextDefaultSkillName,
  isDefaultSkillName,
  normalizeSkillName,
  sanitizeSkillConfigForResponse,
  sanitizeSkillName,
} from "@/src/features/authoring";
import type {
  AgentConfig,
  SkillConfig,
} from "@/src/features/authoring";
import type { MCPServerPublicConfig } from "@/src/features/capabilities/types";
import {
  deleteMcpServerById,
  getMcpServerById,
  listMcpServers,
  saveMcpServer,
} from "@/src/features/capabilities/mcp-servers/service";
import {
  deleteOrganizationHierarchy,
  deleteProjectHierarchy,
} from "@/src/features/platform/server/delete-hierarchy";
import type { Organization, Project } from "@/src/features/platform/types";
import { generateManifest } from "@/src/features/execution/skills";
import { createAdminClient } from "@/src/infrastructure/supabase/admin";
import type { StudioCredentials } from "./auth";
import {
  buildAgentFixture,
  buildMcpServerFixture,
  buildSkillFixture,
  playwrightBaselineScope,
  playwrightManagedFixtureNamePrefix,
  type BaselineHierarchy,
} from "./testData";

type SkillSummary = {
  id: string;
  name: string;
};

type AgentSummary = {
  id: string;
  name: string;
};

type McpServerSummary = {
  id: string;
  name: string;
};

type ManagedEntityKind =
  | "organization"
  | "project"
  | "skill"
  | "agent"
  | "mcpServer";

type ManagedEntityRef = {
  kind: ManagedEntityKind;
  id: string;
  projectId?: string;
};

type CreateEntityOptions = {
  trackForCleanup?: boolean;
  projectId?: string;
};

type SupabaseClient = ReturnType<typeof createAdminClient>;

export class TrellisTestDataApi {
  private baselineHierarchyPromise: Promise<BaselineHierarchy> | null = null;
  private readonly trackedEntities: ManagedEntityRef[] = [];
  private boundHierarchy: BaselineHierarchy | null = null;
  private readonly runNonce = Math.random().toString(36).slice(2, 8);
  private readonly adminSupabase = createAdminClient();
  private sessionSupabasePromise: Promise<SupabaseClient> | null = null;

  constructor(
    private readonly defaultNamespace?: string,
    private readonly ownerCredentials?: StudioCredentials
  ) {}

  private requireSupabaseEnv(name: string): string {
    const value = process.env[name]?.trim();

    if (!value) {
      throw new Error(
        `${name} is required for Playwright test-data auth. Source .env.local or export the variable before running E2E tests.`
      );
    }

    return value;
  }

  private requireOwnerCredentials(): StudioCredentials {
    if (this.ownerCredentials) {
      return this.ownerCredentials;
    }

    throw new Error(
      "Playwright test-data hierarchy operations require authenticated user credentials."
    );
  }

  private async getSessionSupabase(): Promise<SupabaseClient> {
    if (!this.sessionSupabasePromise) {
      this.sessionSupabasePromise = (async () => {
        const credentials = this.requireOwnerCredentials();
        const supabase = createClient(
          this.requireSupabaseEnv("NEXT_PUBLIC_SUPABASE_URL"),
          this.requireSupabaseEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY"),
          {
            auth: {
              persistSession: false,
              autoRefreshToken: false,
            },
          }
        );
        const { error } = await supabase.auth.signInWithPassword({
          email: credentials.email,
          password: credentials.password,
        });

        if (error) {
          throw new Error(
            `Failed to sign in as ${credentials.email} for Playwright test data: ${error.message}`
          );
        }

        return supabase as SupabaseClient;
      })();
    }

    return this.sessionSupabasePromise;
  }

  private assertNoError(
    error: { message: string } | null,
    context: string
  ): void {
    if (error) {
      throw new Error(`${context}: ${error.message}`);
    }
  }

  private ensureRequiredName(name: string, context: string): string {
    const normalizedName = name.trim();

    if (!normalizedName) {
      throw new Error(`${context}: name is required.`);
    }

    return normalizedName;
  }

  private isManagedFixtureName(name: string): boolean {
    return name.startsWith(playwrightManagedFixtureNamePrefix);
  }

  private trackEntity(ref: ManagedEntityRef): void {
    const isDuplicate = this.trackedEntities.some(
      (candidate) =>
        candidate.kind === ref.kind &&
        candidate.id === ref.id &&
        candidate.projectId === ref.projectId
    );

    if (isDuplicate) {
      return;
    }

    this.trackedEntities.push(ref);
  }

  private isAlreadyRemovedError(error: unknown): boolean {
    const message = error instanceof Error ? error.message : String(error);
    return message.includes("HTTP 404") || /not found/i.test(message);
  }

  private async deleteTrackedEntity(ref: ManagedEntityRef): Promise<void> {
    switch (ref.kind) {
      case "organization":
        await this.deleteOrganization(ref.id);
        break;
      case "project":
        await this.deleteProject(ref.id);
        break;
      case "skill":
        await this.deleteSkill(ref.projectId!, ref.id, { force: true });
        break;
      case "agent":
        await this.deleteAgent(ref.projectId!, ref.id);
        break;
      case "mcpServer":
        await this.deleteMcpServer(ref.projectId!, ref.id);
        break;
    }
  }

  buildNamespacedName(label: string, namespace = this.defaultNamespace): string {
    const trimmedLabel = label.trim();

    if (!trimmedLabel) {
      throw new Error("Fixture labels must not be empty.");
    }

    if (!namespace) {
      return `${playwrightManagedFixtureNamePrefix}${trimmedLabel} ${this.runNonce}`;
    }

    return `${playwrightManagedFixtureNamePrefix}${namespace} ${trimmedLabel} ${this.runNonce}`;
  }

  bindHierarchy(hierarchy: BaselineHierarchy): void {
    this.boundHierarchy = hierarchy;
  }

  clearBoundHierarchy(): void {
    this.boundHierarchy = null;
  }

  trackOrganizationForCleanup(organizationId: string): void {
    this.trackEntity({ kind: "organization", id: organizationId });
  }

  trackSkillForCleanup(projectId: string, skillId: string): void {
    this.trackEntity({ kind: "skill", id: skillId, projectId });
  }

  private async resolveProjectId(projectId?: string): Promise<string> {
    if (projectId?.trim()) {
      return projectId.trim();
    }

    if (this.boundHierarchy?.project.id) {
      return this.boundHierarchy.project.id;
    }

    const { project } = await this.ensureBaselineHierarchy();
    return project.id;
  }

  async cleanupTrackedResources(): Promise<void> {
    // Remove consumers before their dependencies, including references added
    // after the resources were created.
    const cleanupOrder: Record<ManagedEntityRef["kind"], number> = {
      agent: 0,
      skill: 1,
      mcpServer: 2,
      project: 3,
      organization: 4,
    };
    const refs = this.trackedEntities.splice(0)
      .reverse()
      .sort((left, right) => cleanupOrder[left.kind] - cleanupOrder[right.kind]);
    const failures: string[] = [];

    for (const ref of refs) {
      try {
        await this.deleteTrackedEntity(ref);
      } catch (error) {
        if (this.isAlreadyRemovedError(error)) {
          continue;
        }

        const message = error instanceof Error ? error.message : String(error);
        failures.push(`${ref.kind}:${ref.id} :: ${message}`);
      }
    }

    if (failures.length > 0) {
      throw new Error(
        `Playwright tracked-resource cleanup failed:\n- ${failures.join("\n- ")}`
      );
    }
  }

  async listOrganizations(): Promise<Organization[]> {
    const supabase = await this.getSessionSupabase();
    const { data, error } = await supabase
      .from("organizations")
      .select("id, name, description, created_at")
      .order("name", { ascending: true });

    this.assertNoError(error, "List organizations failed");
    return (data ?? []) as Organization[];
  }

  async createOrganization(
    name: string,
    description?: string,
    options: CreateEntityOptions = {}
  ): Promise<Organization> {
    const normalizedName = this.ensureRequiredName(
      name,
      "Create organization failed"
    );
    const supabase = await this.getSessionSupabase();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    this.assertNoError(userError, "Create organization failed");
    if (!user) {
      throw new Error("Create organization failed: authenticated user not found.");
    }

    const { data, error } = await supabase
      .from("organizations")
      .insert([
        {
          name: normalizedName,
          description: typeof description === "string" ? description.trim() : null,
          owner_user_id: user.id,
        },
      ])
      .select()
      .single();

    this.assertNoError(error, "Create organization failed");

    if (options.trackForCleanup) {
      this.trackEntity({
        kind: "organization",
        id: data.id,
      });
    }

    return data as Organization;
  }

  private async ensureNamedEntity<T extends { name: string }>(
    listEntities: () => Promise<T[]>,
    createEntity: () => Promise<T>,
    targetName: string
  ): Promise<T> {
    const existing = (await listEntities()).find(
      (entity) => entity.name === targetName
    );

    if (existing) {
      return existing;
    }

    try {
      return await createEntity();
    } catch (error) {
      const concurrentEntity = (await listEntities().catch(() => [] as T[])).find(
        (entity) => entity.name === targetName
      );

      if (concurrentEntity) {
        return concurrentEntity;
      }

      throw error;
    }
  }

  async ensureOrganization(
    name = playwrightBaselineScope.organization.name,
    description = playwrightBaselineScope.organization.description
  ): Promise<Organization> {
    return this.ensureNamedEntity(
      () => this.listOrganizations(),
      () => this.createOrganization(name, description),
      name
    );
  }

  async listProjects(organizationId: string): Promise<Project[]> {
    const supabase = await this.getSessionSupabase();
    const { data, error } = await supabase
      .from("projects")
      .select("*")
      .eq("organization_id", organizationId)
      .order("name", { ascending: true });

    this.assertNoError(error, "List projects failed");
    return (data ?? []) as Project[];
  }

  async createProject(
    organizationId: string,
    name: string,
    description?: string,
    options: CreateEntityOptions = {}
  ): Promise<Project> {
    const normalizedName = this.ensureRequiredName(
      name,
      "Create project failed"
    );
    const supabase = await this.getSessionSupabase();
    const { data, error } = await supabase
      .from("projects")
      .insert([
        {
          organization_id: organizationId,
          name: normalizedName,
          description: typeof description === "string" ? description.trim() : null,
        },
      ])
      .select()
      .single();

    this.assertNoError(error, "Create project failed");

    if (options.trackForCleanup) {
      this.trackEntity({
        kind: "project",
        id: data.id,
      });
    }

    return data as Project;
  }

  async ensureProject(
    organizationId: string,
    name = playwrightBaselineScope.project.name,
    description = playwrightBaselineScope.project.description
  ): Promise<Project> {
    return this.ensureNamedEntity(
      () => this.listProjects(organizationId),
      () => this.createProject(organizationId, name, description),
      name
    );
  }

  async ensureBaselineHierarchy(): Promise<BaselineHierarchy> {
    if (!this.baselineHierarchyPromise) {
      this.baselineHierarchyPromise = (async () => {
        const organization = await this.ensureOrganization();
        const project = await this.ensureProject(organization.id);
        return { organization, project };
      })();
    }

    return this.baselineHierarchyPromise;
  }

  async createIsolatedHierarchy(): Promise<BaselineHierarchy> {
    const organization = await this.createOrganization(
      this.buildNamespacedName("Organization"),
      "Parallel-safe Playwright organization fixture.",
      { trackForCleanup: true }
    );
    const project = await this.createProject(
      organization.id,
      this.buildNamespacedName("Project"),
      "Parallel-safe Playwright project fixture.",
      { trackForCleanup: true }
    );

    return { organization, project };
  }

  async deleteOrganization(organizationId: string): Promise<void> {
    await deleteOrganizationHierarchy(organizationId, this.adminSupabase);
  }

  async deleteProject(projectId: string): Promise<void> {
    await deleteProjectHierarchy(projectId, this.adminSupabase, {
      allowDefaultProject: true,
    });
  }

  async listSkills(projectId: string): Promise<SkillSummary[]> {
    const { data, error } = await this.adminSupabase
      .from("skills")
      .select("id, name")
      .eq("project_id", projectId)
      .order("name", { ascending: true });

    this.assertNoError(error, "List skills failed");
    return (data ?? []) as SkillSummary[];
  }

  async getSkill(projectId: string, skillId: string): Promise<SkillConfig> {
    const { data, error } = await this.adminSupabase
      .from("skills")
      .select("*")
      .eq("id", skillId)
      .eq("project_id", projectId)
      .single();

    this.assertNoError(error, "Get skill failed");
    return sanitizeSkillConfigForResponse(data as SkillConfig);
  }

  async createSkill(
    overrides: Partial<SkillConfig> = {},
    options: CreateEntityOptions = {}
  ): Promise<SkillConfig> {
    const projectId = await this.resolveProjectId(
      options.projectId || overrides.project_id
    );
    const draft = buildSkillFixture(projectId, overrides);
    const normalizedId =
      typeof draft.id === "string" && draft.id.trim().length > 0
        ? draft.id.trim()
        : randomUUID();
    const normalizedName = sanitizeSkillName(
      typeof draft.name === "string" ? draft.name : ""
    );
    const normalizedDescription =
      typeof draft.description === "string" ? draft.description.trim() : "";

    if (!normalizedName) {
      throw new Error("Create skill failed: Skill name is required.");
    }

    const [serversResponse, existingSkillsResponse] =
      await Promise.all([
        this.adminSupabase
          .from("mcp_servers")
          .select("*")
          .eq("project_id", projectId),
        this.adminSupabase.from("skills").select("name").eq("project_id", projectId),
      ]);

    this.assertNoError(serversResponse.error, "Create skill failed");
    this.assertNoError(existingSkillsResponse.error, "Create skill failed");

    const existingSkillNames = (existingSkillsResponse.data ?? []).map(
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

    if (hasRequestedNameConflict && resolvedName === normalizedName) {
      throw new Error(
        `Create skill failed (409): A skill named "${normalizedName}" already exists in this project.`
      );
    }

    const payload: SkillConfig = {
      ...draft,
      id: normalizedId,
      project_id: projectId,
      name: resolvedName,
      description: normalizedDescription,
      mcp_servers: draft.mcp_servers || [],
      system_prompt: draft.system_prompt || "",
      state_schema: draft.state_schema || {},
      persistence:
        draft.persistence || {
          checkpointer: "postgresSaver",
          ttl_seconds: 3600,
          store_ttl: 3600,
        },
    };

    const skillRecord = {
      id: payload.id,
      project_id: payload.project_id,
      name: payload.name,
      description: payload.description,
      tags: payload.tags || [],
      model: payload.model,
      mcp_servers: payload.mcp_servers,
      system_prompt: payload.system_prompt,
      state_schema: payload.state_schema,
      persistence: payload.persistence,
      orchestration: payload.orchestration,
      compiled_manifest: generateManifest(
        payload,
        serversResponse.data ?? []
      ),
    };

    const { data, error } = await this.adminSupabase
      .from("skills")
      .insert(skillRecord)
      .select()
      .single();

    this.assertNoError(error, "Create skill failed");

    if (options.trackForCleanup) {
      this.trackEntity({
        kind: "skill",
        id: data.id,
        projectId,
      });
    }

    return sanitizeSkillConfigForResponse(data as SkillConfig);
  }

  async createNamespacedSkill(
    label: string,
    overrides: Partial<SkillConfig> = {},
    options: CreateEntityOptions = {}
  ): Promise<SkillConfig> {
    return this.createSkill(
      {
        ...overrides,
        name: overrides.name || this.buildNamespacedName(label),
      },
      { ...options, trackForCleanup: true }
    );
  }

  async deleteSkill(
    projectId: string,
    skillId: string,
    options: { force?: boolean } = {}
  ): Promise<void> {
    const { data: agents, error: agentsError } = await this.adminSupabase
      .from("agents")
      .select("id, name, skills")
      .eq("project_id", projectId);

    this.assertNoError(agentsError, "Delete skill failed");

    const conflictingAgents = (agents ?? []).filter((agent) => {
      if (!Array.isArray(agent.skills)) {
        return false;
      }

      return agent.skills.includes(skillId);
    });

    if (conflictingAgents.length > 0 && !options.force) {
      throw new Error(
        "Delete skill failed (409): This skill is still assigned to one or more agents and must be confirmed before deletion."
      );
    }

    for (const agent of conflictingAgents) {
      const updatedSkills = Array.isArray(agent.skills)
        ? agent.skills.filter((assignedSkillId: string) => assignedSkillId !== skillId)
        : [];

      const { error } = await this.adminSupabase
        .from("agents")
        .update({
          skills: updatedSkills,
          updated_at: new Date().toISOString(),
        })
        .eq("id", agent.id)
        .eq("project_id", projectId);

      this.assertNoError(error, "Delete skill failed");
    }

    const { data, error } = await this.adminSupabase
      .from("skills")
      .delete()
      .eq("id", skillId)
      .eq("project_id", projectId)
      .select("id")
      .maybeSingle();

    this.assertNoError(error, "Delete skill failed");

    if (!data) {
      throw new Error("Delete skill failed (404): Skill not found.");
    }
  }

  async listAgents(projectId: string): Promise<AgentSummary[]> {
    const { data, error } = await this.adminSupabase
      .from("agents")
      .select("*")
      .eq("project_id", projectId)
      .order("created_at", { ascending: false });

    this.assertNoError(error, "List agents failed");
    return (data ?? []) as AgentSummary[];
  }

  async getAgent(projectId: string, agentId: string): Promise<AgentConfig> {
    const { data, error } = await this.adminSupabase
      .from("agents")
      .select("*")
      .eq("id", agentId)
      .eq("project_id", projectId)
      .single();

    this.assertNoError(error, "Get agent failed");
    return data as AgentConfig;
  }

  async createAgent(
    overrides: Partial<AgentConfig> = {},
    options: CreateEntityOptions = {}
  ): Promise<AgentConfig> {
    const projectId = await this.resolveProjectId(
      options.projectId || overrides.project_id
    );
    const draft = buildAgentFixture(projectId, overrides);
    const payload = {
      ...draft,
      id:
        typeof draft.id === "string" && draft.id.trim().length > 0
          ? draft.id.trim()
          : randomUUID(),
      project_id: projectId,
    };

    const { data, error } = await this.adminSupabase
      .from("agents")
      .insert(payload)
      .select()
      .single();

    this.assertNoError(error, "Create agent failed");

    if (options.trackForCleanup) {
      this.trackEntity({
        kind: "agent",
        id: data.id,
        projectId,
      });
    }

    return data as AgentConfig;
  }

  async createNamespacedAgent(
    label: string,
    overrides: Partial<AgentConfig> = {},
    options: CreateEntityOptions = {}
  ): Promise<AgentConfig> {
    return this.createAgent(
      {
        ...overrides,
        name: overrides.name || this.buildNamespacedName(label),
      },
      { ...options, trackForCleanup: true }
    );
  }

  async deleteAgent(projectId: string, agentId: string): Promise<void> {
    const { error } = await this.adminSupabase
      .from("agents")
      .delete()
      .eq("id", agentId)
      .eq("project_id", projectId);

    this.assertNoError(error, "Delete agent failed");
  }

  async listMcpServers(projectId: string): Promise<McpServerSummary[]> {
    return (await listMcpServers(projectId, this.adminSupabase)) as McpServerSummary[];
  }

  async getMcpServer(
    projectId: string,
    serverId: string
  ): Promise<MCPServerPublicConfig> {
    return getMcpServerById(serverId, projectId, this.adminSupabase);
  }

  async createMcpServer(
    overrides: Partial<MCPServerPublicConfig> = {},
    options: CreateEntityOptions = {}
  ): Promise<MCPServerPublicConfig> {
    const projectId = await this.resolveProjectId(
      options.projectId || overrides.project_id
    );
    const server = await saveMcpServer(
      buildMcpServerFixture(projectId, overrides),
      this.adminSupabase
    );

    if (options.trackForCleanup) {
      this.trackEntity({
        kind: "mcpServer",
        id: server.id,
        projectId,
      });
    }

    return server;
  }

  async createNamespacedMcpServer(
    label: string,
    overrides: Partial<MCPServerPublicConfig> = {},
    options: CreateEntityOptions = {}
  ): Promise<MCPServerPublicConfig> {
    return this.createMcpServer(
      {
        ...overrides,
        name: overrides.name || this.buildNamespacedName(label),
      },
      { ...options, trackForCleanup: true }
    );
  }

  async deleteMcpServer(projectId: string, serverId: string): Promise<void> {
    await deleteMcpServerById(serverId, projectId, this.adminSupabase);
  }

  async resetBaselineProjectData(): Promise<void> {
    const { project } = await this.ensureBaselineHierarchy();
    const [skills, agents, servers] = await Promise.all([
      this.listSkills(project.id),
      this.listAgents(project.id),
      this.listMcpServers(project.id),
    ]);

    await Promise.all([
      ...skills
        .filter((skill) => this.isManagedFixtureName(skill.name))
        .map((skill) => this.deleteSkill(project.id, skill.id, { force: true })),
      ...agents
        .filter((agent) => this.isManagedFixtureName(agent.name))
        .map((agent) => this.deleteAgent(project.id, agent.id)),
    ]);
    await Promise.all([
      ...servers
        .filter((server) => this.isManagedFixtureName(server.name))
        .map((server) => this.deleteMcpServer(project.id, server.id)),
    ]);

  }
}
