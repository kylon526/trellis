import type { ManifestEdge, ManifestNode } from "./manifest-types";
import { branchRouteHandle } from "./branch";

type ExecutionConnection = Pick<
  ManifestEdge,
  "source" | "target" | "sourceHandle" | "targetHandle"
>;

const sameHandle = (
  left: string | null | undefined,
  right: string | null | undefined
) => (left ?? null) === (right ?? null);

export function getConflictingExecutionEdgeIds(
  edges: ManifestEdge[],
  connection: ExecutionConnection,
  replacingEdgeId?: string
): string[] {
  const otherEdges = replacingEdgeId
    ? edges.filter(edge => edge.id !== replacingEdgeId)
    : edges;
  return otherEdges.filter(edge =>
    (edge.source === connection.source &&
      sameHandle(edge.sourceHandle, connection.sourceHandle)) ||
    (edge.target === connection.target &&
      sameHandle(edge.targetHandle, connection.targetHandle))
  ).map(edge => edge.id);
}

export function validateExecutionConnections(
  nodes: ManifestNode[],
  edges: ManifestEdge[]
): string[] {
  const issues: string[] = [];
  const nodeById = new Map(nodes.map(node => [node.id, node]));
  const labels = new Map(nodes.map(node => [
    node.id,
    String(node.data.label || node.id),
  ]));
  const sourceCounts = new Map<string, number>();
  const targetCounts = new Map<string, number>();
  const sourceLabels = new Map<string, string>();
  const targetLabels = new Map<string, string>();
  for (const edge of edges) {
    const source = nodeById.get(edge.source);
    const validSourceHandle = source?.type === "branch"
      ? source.data.routes?.some(route => edge.sourceHandle === branchRouteHandle(route.id))
      : edge.sourceHandle == null;
    if (!validSourceHandle) {
      issues.push(`${labels.get(edge.source) ?? edge.source}: an edge references an invalid execution output handle`);
    }
    if (edge.targetHandle != null) {
      issues.push(`${labels.get(edge.target) ?? edge.target}: an edge references an invalid execution input handle`);
    }
    if (edge.data?.label?.trim()) {
      issues.push(`${labels.get(edge.source) ?? edge.source}: conditional execution edges are unsupported; use a Path Selector`);
    }
  }
  if (issues.length > 0) return issues;

  for (const edge of edges) {
    const sourceKey = `${edge.source}\u0000${edge.sourceHandle ?? ""}`;
    const targetKey = `${edge.target}\u0000${edge.targetHandle ?? ""}`;
    sourceCounts.set(sourceKey, (sourceCounts.get(sourceKey) ?? 0) + 1);
    targetCounts.set(targetKey, (targetCounts.get(targetKey) ?? 0) + 1);
    sourceLabels.set(sourceKey, labels.get(edge.source) ?? edge.source);
    targetLabels.set(targetKey, labels.get(edge.target) ?? edge.target);
  }

  for (const [key, count] of sourceCounts) {
    if (count > 1) {
      issues.push(`${sourceLabels.get(key)}: an execution output has more than one connection`);
    }
  }
  for (const [key, count] of targetCounts) {
    if (count > 1) {
      issues.push(`${targetLabels.get(key)}: the execution input has more than one connection`);
    }
  }
  return issues;
}
