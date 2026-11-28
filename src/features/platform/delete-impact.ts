export type DeleteEntityType = "organization" | "project";

export interface DeleteImpact {
  projects: number;
  apps: number;
  agents: number;
  skills: number;
  mcpServers: number;
  totalDescendants: number;
}

export type DeletePreviewGroupKey = keyof Omit<
  DeleteImpact,
  "totalDescendants"
>;

export interface DeletePreviewEntity {
  id: string;
  label: string;
  meta?: string;
}

export interface DeletePreviewGroup {
  key: DeletePreviewGroupKey;
  label: string;
  count: number;
  entities: DeletePreviewEntity[];
}

export const DELETE_PREVIEW_GROUP_LABELS: Record<
  DeletePreviewGroupKey,
  string
> = {
  projects: "Projects",
  apps: "Apps",
  agents: "Agents",
  skills: "Skills",
  mcpServers: "MCP Servers",
};

export interface DeletePreview {
  entityType: DeleteEntityType;
  entityId: string;
  entityName: string;
  impact: DeleteImpact;
  details: DeletePreviewGroup[];
}
