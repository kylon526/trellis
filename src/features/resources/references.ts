import type { ManifestNode } from "@/src/features/authoring/manifest-types";

export type ResourceKind = "skill" | "mcp-server";

// These IDs are authoritative for both compilation and resource discovery.
export function getNodeResourceReference(node: ManifestNode) {
  if (node.type === "mcp_node") return { kind: "mcp-server" as const, id: node.data.serverId };
  return null;
}

export interface ResourceLink {
  id: string;
  name: string;
  href: string;
  missing?: boolean;
}

export interface ResourceRelationships {
  servers: ResourceLink[];
  skills: ResourceLink[];
  agents: ResourceLink[];
}
