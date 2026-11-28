import {
  getDataUtilityDependencies,
  type CanvasDataConnection,
} from "@/src/features/authoring";
import type { ManifestEdge, ManifestNode } from "./types";

const DATA_UTILITY_TYPES = new Set([
  "split_object",
  "pack_object",
  "constant_value",
  "build_array",
  "file_export",
]);

const isDataUtility = (node: ManifestNode | undefined) =>
  Boolean(node && DATA_UTILITY_TYPES.has(node.type));

export class DataConnectionValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DataConnectionValidationError";
  }
}

export type DataConnectionAvailabilityReason =
  | "source-unreachable"
  | "source-after-consumer"
  | "source-may-not-run"
  | "utility-cycle";

export interface DataConnectionAvailabilityIssue {
  connectionId: string;
  sourceId: string;
  targetId: string;
  consumerId: string;
  reason: DataConnectionAvailabilityReason;
}

function getReachableNodeIds(nodes: ManifestNode[], edges: ManifestEdge[]) {
  const trigger = nodes.find((node) => node.type === "trigger");
  if (!trigger) throw new Error("Manifest is missing a trigger node.");

  const nodeIds = new Set(nodes.map((node) => node.id));
  const outgoing = new Map<string, ManifestEdge[]>();
  for (const edge of edges) {
    const group = outgoing.get(edge.source) || [];
    group.push(edge);
    outgoing.set(edge.source, group);
  }

  const reachable = new Set([trigger.id]);
  const pending = [trigger.id];
  while (pending.length > 0) {
    const source = pending.pop()!;
    for (const edge of outgoing.get(source) || []) {
      if (nodeIds.has(edge.target) && !reachable.has(edge.target)) {
        reachable.add(edge.target);
        pending.push(edge.target);
      }
    }
  }

  return { trigger, reachable };
}

/**
 * Returns wires which cannot have a value by the time their executable
 * consumer runs. Data wires intentionally do not schedule nodes, so an
 * execution producer must dominate every consumer which reads its value.
 * Data-only utilities are evaluated lazily and inherit the same requirement
 * from their transitive inputs.
 */
export function getDataConnectionAvailabilityIssues(
  nodes: ManifestNode[],
  edges: ManifestEdge[],
  connections: CanvasDataConnection[]
): DataConnectionAvailabilityIssue[] {
  if (connections.length === 0) return [];

  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  const { trigger, reachable } = getReachableNodeIds(nodes, edges);
  const executableIds = new Set(
    nodes
      .filter((node) => reachable.has(node.id) && !isDataUtility(node))
      .map((node) => node.id)
  );
  const predecessors = new Map<string, Set<string>>();
  for (const id of executableIds) predecessors.set(id, new Set());
  for (const edge of edges) {
    if (executableIds.has(edge.source) && executableIds.has(edge.target)) {
      predecessors.get(edge.target)!.add(edge.source);
    }
  }

  const outgoing = new Map<string, Set<string>>();
  for (const edge of edges) {
    if (!executableIds.has(edge.source) || !executableIds.has(edge.target)) {
      continue;
    }
    const targets = outgoing.get(edge.source) || new Set<string>();
    targets.add(edge.target);
    outgoing.set(edge.source, targets);
  }
  const canReach = (sourceId: string, targetId: string) => {
    const visited = new Set<string>();
    const pending = [sourceId];
    while (pending.length > 0) {
      const current = pending.pop()!;
      if (current === targetId) return true;
      if (visited.has(current)) continue;
      visited.add(current);
      pending.push(...(outgoing.get(current) || []));
    }
    return false;
  };

  const allExecutableIds = new Set(executableIds);
  const dominators = new Map<string, Set<string>>();
  for (const id of executableIds) {
    dominators.set(
      id,
      id === trigger.id ? new Set([id]) : new Set(allExecutableIds)
    );
  }

  let changed = true;
  while (changed) {
    changed = false;
    for (const id of executableIds) {
      if (id === trigger.id) continue;
      const incoming = [...(predecessors.get(id) || [])];
      let next = new Set(allExecutableIds);
      if (incoming.length === 0) {
        next = new Set();
      } else {
        for (const predecessor of incoming) {
          const predecessorDominators = dominators.get(predecessor)!;
          next = new Set(
            [...next].filter((candidate) =>
              predecessorDominators.has(candidate)
            )
          );
        }
      }
      next.add(id);
      const previous = dominators.get(id)!;
      if (
        previous.size !== next.size ||
        [...previous].some((candidate) => !next.has(candidate))
      ) {
        dominators.set(id, next);
        changed = true;
      }
    }
  }

  const incomingData = new Map<string, CanvasDataConnection[]>();
  for (const connection of connections) {
    const group = incomingData.get(connection.target) || [];
    group.push(connection);
    incomingData.set(connection.target, group);
  }

  const issues = new Map<string, DataConnectionAvailabilityIssue>();
  const reportIssue = (
    connection: CanvasDataConnection,
    consumerId: string,
    reason: DataConnectionAvailabilityReason
  ) => {
    const key = `${connection.id}\u0000${consumerId}\u0000${reason}`;
    if (issues.has(key)) return;
    issues.set(key, {
      connectionId: connection.id,
      sourceId: connection.source,
      targetId: connection.target,
      consumerId,
      reason,
    });
  };
  const sourceIsAvailable = (
    sourceId: string,
    consumerId: string,
    visitingUtilities: Set<string>
  ): DataConnectionAvailabilityReason | null => {
    const source = nodeById.get(sourceId);
    if (!source) return "source-unreachable";
    if (!isDataUtility(source)) {
      if (source.id === trigger.id) return null;
      if (!executableIds.has(source.id)) return "source-unreachable";
      if (
        source.id !== consumerId &&
        dominators.get(consumerId)?.has(source.id)
      ) {
        return null;
      }
      return source.id === consumerId || canReach(consumerId, source.id)
        ? "source-after-consumer"
        : "source-may-not-run";
    }

    if (visitingUtilities.has(source.id)) return "utility-cycle";
    const nextVisiting = new Set(visitingUtilities).add(source.id);
    let unavailableReason: DataConnectionAvailabilityReason | null = null;
    for (const dependency of incomingData.get(source.id) || []) {
      const reason = sourceIsAvailable(
        dependency.source,
        consumerId,
        nextVisiting
      );
      if (reason) {
        reportIssue(dependency, consumerId, reason);
        unavailableReason ||= reason;
      }
    }
    return unavailableReason;
  };

  for (const consumerId of executableIds) {
    if (consumerId === trigger.id) continue;
    for (const connection of incomingData.get(consumerId) || []) {
      const reason = sourceIsAvailable(
        connection.source,
        consumerId,
        new Set()
      );
      if (reason) {
        reportIssue(connection, consumerId, reason);
      }
    }
    const consumer = nodeById.get(consumerId)!;
    for (const utility of getDataUtilityDependencies(nodes, [consumer])) {
      sourceIsAvailable(utility.id, consumerId, new Set());
    }
  }

  return [...issues.values()];
}

export function getUnavailableDataConnectionIds(
  nodes: ManifestNode[],
  edges: ManifestEdge[],
  connections: CanvasDataConnection[]
) {
  return new Set(
    getDataConnectionAvailabilityIssues(nodes, edges, connections).map(
      issue => issue.connectionId
    )
  );
}

export function describeDataConnectionAvailabilityIssue(
  issue: DataConnectionAvailabilityIssue,
  nodes: ManifestNode[]
) {
  const labels = new Map(
    nodes.map(node => [node.id, String(node.data.label || node.id)])
  );
  const source = labels.get(issue.sourceId) || issue.sourceId;
  const consumer = labels.get(issue.consumerId) || issue.consumerId;
  switch (issue.reason) {
    case "source-unreachable":
      return `${source} is not on an executable path before ${consumer}.`;
    case "source-after-consumer":
      return `${source} is downstream of ${consumer} and cannot provide this value before it runs.`;
    case "source-may-not-run":
      return `${source} does not run on every execution path to ${consumer}.`;
    case "utility-cycle":
      return `Data utilities supplying ${consumer} contain a cycle.`;
  }
}

/** Keep only execution paths originating at the trigger; data wires never schedule nodes. */
export function getExecutionTopology(
  nodes: ManifestNode[],
  edges: ManifestEdge[]
) {
  const { reachable } = getReachableNodeIds(nodes, edges);

  const executable = nodes.filter(node => reachable.has(node.id));
  const connectedUtility = executable.find(node => isDataUtility(node));
  if (connectedUtility) throw new Error(`${connectedUtility.data.label} cannot have execution connections.`);
  return {
    nodes: [...executable, ...getDataUtilityDependencies(nodes, executable)],
    // Preserve invalid targets on active paths so graph validation still catches them.
    edges: edges.filter((edge) => reachable.has(edge.source)),
  };
}
