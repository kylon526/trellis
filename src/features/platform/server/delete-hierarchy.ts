import type { SupabaseClient } from "@supabase/supabase-js";
import { DELETE_PREVIEW_GROUP_LABELS } from "@/src/features/platform/delete-impact";
import type {
  DeleteImpact,
  DeletePreview,
  DeletePreviewEntity,
  DeletePreviewGroup,
  DeletePreviewGroupKey,
} from "@/src/features/platform/delete-impact";

type NamedEntity = {
  id: string;
  name: string;
};

type DatabaseClient = SupabaseClient;

type DeleteProjectOptions = {
  allowDefaultProject?: boolean;
};

type ProjectDetailRow = {
  id: string;
  name?: string | null;
  label?: string | null;
  action?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
};

type ProjectDetailConfig = {
  key: Exclude<DeletePreviewGroupKey, "projects">;
  table: string;
  select: string;
  orderBy?: {
    column: string;
    ascending?: boolean;
  };
  mapRow: (row: ProjectDetailRow) => DeletePreviewEntity;
};

const PROJECT_DETAIL_CONFIGS: ProjectDetailConfig[] = [
  { key: "apps", table: "apps", select: "id, name", orderBy: { column: "name", ascending: true }, mapRow: row => ({ id: row.id, label: row.name || "Untitled App" }) },
  {
    key: "agents",
    table: "agents",
    select: "id, name",
    orderBy: { column: "name", ascending: true },
    mapRow: (row) => ({
      id: row.id,
      label: row.name || "Untitled agent",
    }),
  },
  {
    key: "skills",
    table: "skills",
    select: "id, name",
    orderBy: { column: "name", ascending: true },
    mapRow: (row) => ({
      id: row.id,
      label: row.name || "Untitled skill",
    }),
  },
  {
    key: "mcpServers",
    table: "mcp_servers",
    select: "id, name",
    orderBy: { column: "name", ascending: true },
    mapRow: (row) => ({
      id: row.id,
      label: row.name || "Untitled MCP server",
    }),
  },
];

const IMPACT_KEYS: DeletePreviewGroupKey[] = [
  "projects",
  "apps",
  "agents",
  "skills",
  "mcpServers",
];

function createEmptyImpact(): DeleteImpact {
  return {
    projects: 0,
    apps: 0,
    agents: 0,
    skills: 0,
    mcpServers: 0,
    totalDescendants: 0,
  };
}

function finalizeImpact(impact: DeleteImpact): DeleteImpact {
  return {
    ...impact,
    totalDescendants: IMPACT_KEYS.reduce(
      (total, key) => total + impact[key],
      0
    ),
  };
}

function buildGroup(
  key: DeletePreviewGroupKey,
  entities: DeletePreviewEntity[]
): DeletePreviewGroup {
  return {
    key,
    label: DELETE_PREVIEW_GROUP_LABELS[key],
    count: entities.length,
    entities,
  };
}

function buildImpactFromGroups(groups: DeletePreviewGroup[]): DeleteImpact {
  const impact = createEmptyImpact();

  for (const group of groups) {
    impact[group.key] = group.count;
  }

  return finalizeImpact(impact);
}

async function loadNamedEntity(
  table: "organizations" | "projects",
  id: string,
  supabase: DatabaseClient
): Promise<NamedEntity> {
  const { data, error } = await supabase
    .from(table)
    .select("id, name")
    .eq("id", id)
    .maybeSingle();

  if (error) {
    throw new HierarchyDeleteError(error.message, 500);
  }

  if (!data) {
    throw new HierarchyDeleteError(
      `${table.slice(0, -1).replace("_", " ")} not found.`,
      404
    );
  }

  return data as NamedEntity;
}

async function listProjectsForOrganization(
  organizationId: string,
  supabase: DatabaseClient
): Promise<NamedEntity[]> {
  const { data, error } = await supabase
    .from("projects")
    .select("id, name")
    .eq("organization_id", organizationId)
    .order("name", { ascending: true });

  if (error) {
    throw new HierarchyDeleteError(error.message, 500);
  }

  return (data ?? []) as NamedEntity[];
}

async function listRowsByProjectIds<T extends ProjectDetailRow>(
  table: string,
  select: string,
  projectIds: string[],
  supabase: DatabaseClient,
  orderBy?: {
    column: string;
    ascending?: boolean;
  }
): Promise<T[]> {
  if (projectIds.length === 0) {
    return [];
  }

  let query = supabase.from(table).select(select);
  query =
    projectIds.length === 1
      ? query.eq("project_id", projectIds[0])
      : query.in("project_id", projectIds);

  if (orderBy) {
    query = query.order(orderBy.column, {
      ascending: orderBy.ascending ?? true,
    });
  }

  const { data, error } = await query;
  if (error) {
    throw new HierarchyDeleteError(error.message, 500);
  }

  return (data ?? []) as unknown as T[];
}

async function loadProjectScopedGroups(
  projectIds: string[],
  supabase: DatabaseClient
): Promise<DeletePreviewGroup[]> {
  const groups = await Promise.all(
    PROJECT_DETAIL_CONFIGS.map(async (config) => {
      const rows = await listRowsByProjectIds(
        config.table,
        config.select,
        projectIds,
        supabase,
        config.orderBy
      );

      return buildGroup(
        config.key,
        rows.map((row) => config.mapRow(row))
      );
    })
  );

  return groups;
}

function throwHierarchyDeleteError(error: { code: string; message: string }): never {
  if (error.code === "23503") {
    throw new HierarchyDeleteError("Retained resource releases protect this hierarchy from deletion.", 409);
  }
  const status = error.code === "P0002" ? 404
    : error.code === "P2008" ? 400
      : error.code === "P2006" || error.code === "P2001" ? 409 : 500;
  throw new HierarchyDeleteError(error.message, status);
}

export class HierarchyDeleteError extends Error {
  status: number;

  constructor(message: string, status = 500) {
    super(message);
    this.name = "HierarchyDeleteError";
    this.status = status;
  }
}

export async function getProjectDeletePreview(
  projectId: string,
  supabase: DatabaseClient
): Promise<DeletePreview> {
  const project = await loadNamedEntity("projects", projectId, supabase);
  const details = await loadProjectScopedGroups([project.id], supabase);

  return {
    entityType: "project",
    entityId: project.id,
    entityName: project.name,
    impact: buildImpactFromGroups(details),
    details,
  };
}

export async function getOrganizationDeletePreview(
  organizationId: string,
  supabase: DatabaseClient
): Promise<DeletePreview> {
  const organization = await loadNamedEntity(
    "organizations",
    organizationId,
    supabase
  );
  const projects = await listProjectsForOrganization(organization.id, supabase);
  const projectDetails = await loadProjectScopedGroups(
    projects.map((project) => project.id),
    supabase
  );
  const details = [
    buildGroup(
      "projects",
      projects.map((project) => ({
        id: project.id,
        label: project.name,
      }))
    ),
    ...projectDetails,
  ];

  return {
    entityType: "organization",
    entityId: organization.id,
    entityName: organization.name,
    impact: buildImpactFromGroups(details),
    details,
  };
}

export async function deleteProjectHierarchy(
  projectId: string,
  supabase: DatabaseClient,
  options: DeleteProjectOptions = {}
): Promise<DeletePreview> {
  const preview = await getProjectDeletePreview(projectId, supabase);

  if (
    !options.allowDefaultProject &&
    preview.entityName === "Default Project"
  ) {
    throw new HierarchyDeleteError(
      "The Default Project cannot be deleted.",
      400
    );
  }

  const { error } = await supabase.rpc("delete_project_hierarchy", {
    p_project_id: preview.entityId,
    p_allow_default_project: options.allowDefaultProject ?? false,
  });
  if (error) throwHierarchyDeleteError(error);

  return preview;
}

export async function deleteOrganizationHierarchy(
  organizationId: string,
  supabase: DatabaseClient
): Promise<DeletePreview> {
  const preview = await getOrganizationDeletePreview(organizationId, supabase);

  const { error } = await supabase.rpc("delete_organization_hierarchy", {
    p_organization_id: preview.entityId,
  });
  if (error) throwHierarchyDeleteError(error);

  return preview;
}
