import type {
  BranchInputDefinition,
  BranchNodeData,
  BranchTemplateSegment,
  ManifestEdge,
  ManifestNode,
} from "./manifest-types";

export const BRANCH_ADD_INPUT_ID = "__branch_add_input__";

export const branchRouteHandle = (routeId: string) =>
  `branch-route:${encodeURIComponent(routeId)}`;

export const parseBranchRouteHandle = (
  handle: string | null | undefined
): string | null => {
  if (!handle?.startsWith("branch-route:")) return null;
  try {
    return decodeURIComponent(handle.slice("branch-route:".length));
  } catch {
    return null;
  }
};

export const branchDecisionStateKey = (nodeId: string) =>
  `__branch__:${encodeURIComponent(nodeId)}`;

export const createDefaultBranchData = (label: string): BranchNodeData => ({
  label,
  inputs: [],
  input_mapping: {},
  routes: [
    {
      id: crypto.randomUUID(),
      label: "Matches",
      criterion: [],
    },
    {
      id: crypto.randomUUID(),
      label: "Otherwise",
      criterion: [],
      fallback: true,
    },
  ],
});

export function renderBranchTemplate(
  segments: BranchTemplateSegment[] | undefined,
  inputs: BranchInputDefinition[],
  values?: Record<string, unknown>
) {
  const byId = new Map(inputs.map(input => [input.id, input]));
  return (segments ?? []).map(segment => {
    if (segment.type === "text") return segment.value;
    const input = byId.get(segment.inputId);
    if (!input) return "{{missing input}}";
    if (!values) return `{{${input.name}}}`;
    const value = values[input.id];
    return JSON.stringify(value) ?? String(value);
  }).join("");
}

export function parseBranchTemplate(
  value: string,
  inputs: BranchInputDefinition[]
): BranchTemplateSegment[] {
  const byName = new Map(inputs.map(input => [input.name.trim(), input]));
  const segments: BranchTemplateSegment[] = [];
  const token = /\{\{\s*([^{}]+?)\s*\}\}/g;
  let cursor = 0;
  let match: RegExpExecArray | null;
  while ((match = token.exec(value)) !== null) {
    if (match.index > cursor) {
      segments.push({ type: "text", value: value.slice(cursor, match.index) });
    }
    const input = byName.get(match[1]);
    if (input) segments.push({ type: "input", inputId: input.id });
    else segments.push({ type: "text", value: match[0] });
    cursor = match.index + match[0].length;
  }
  if (cursor < value.length) {
    segments.push({ type: "text", value: value.slice(cursor) });
  }
  return segments;
}

export function validateBranchNodes(
  nodes: ManifestNode[],
  edges: ManifestEdge[]
): string[] {
  const trigger = nodes.find(node => node.type === "trigger");
  if (!trigger) return [];
  const outgoing = new Map<string, ManifestEdge[]>();
  edges.forEach(edge => outgoing.set(edge.source, [
    ...(outgoing.get(edge.source) ?? []),
    edge,
  ]));
  const reachable = new Set([trigger.id]);
  const pending = [trigger.id];
  while (pending.length > 0) {
    for (const edge of outgoing.get(pending.pop()!) ?? []) {
      if (reachable.has(edge.target)) continue;
      reachable.add(edge.target);
      pending.push(edge.target);
    }
  }

  const issues: string[] = [];
  for (const node of nodes) {
    if (node.type !== "branch" || !reachable.has(node.id)) continue;
    const prefix = node.data.label || node.id;
    const inputs = node.data.inputs ?? [];
    const routes = node.data.routes ?? [];
    const inputNames = inputs.map(input => input.name.trim());
    if (inputNames.some(name => !name)) issues.push(`${prefix}: every input needs a name`);
    if (new Set(inputNames).size !== inputNames.length) issues.push(`${prefix}: input names must be unique`);
    const inputIds = new Set(inputs.map(input => input.id));
    const fallbackRoutes = routes.filter(route => route.fallback);
    const conditionalRoutes = routes.filter(route => !route.fallback);
    if (conditionalRoutes.length === 0) issues.push(`${prefix}: add at least one conditional route`);
    if (fallbackRoutes.length !== 1) issues.push(`${prefix}: configure exactly one fallback route`);
    const routeNames = routes.map(route => route.label.trim());
    if (routeNames.some(name => !name)) issues.push(`${prefix}: every route needs a name`);
    if (new Set(routeNames).size !== routeNames.length) issues.push(`${prefix}: route names must be unique`);
    for (const route of conditionalRoutes) {
      if (!renderBranchTemplate(route.criterion, inputs).trim()) {
        issues.push(`${prefix}: ${route.label || "route"} needs a criterion`);
      }
      const missingReference = route.criterion.some(
        segment => segment.type === "input" && !inputIds.has(segment.inputId)
      );
      if (missingReference) issues.push(`${prefix}: ${route.label || "route"} references a missing input`);
    }
    const routeIds = new Set(routes.map(route => route.id));
    if (routes.some(route => typeof route.id !== "string" || !route.id.trim())) {
      issues.push(`${prefix}: every route needs a non-empty ID`);
    }
    if (routeIds.size !== routes.length) issues.push(`${prefix}: route IDs must be unique`);
    for (const edge of outgoing.get(node.id) ?? []) {
      const routeId = parseBranchRouteHandle(edge.sourceHandle);
      if (!routeId || !routeIds.has(routeId)) {
        issues.push(`${prefix}: an outgoing edge is not attached to a current route`);
      }
    }
    for (const route of routes) {
      const count = (outgoing.get(node.id) ?? []).filter(
        edge => parseBranchRouteHandle(edge.sourceHandle) === route.id
      ).length;
      if (count === 0) {
        issues.push(`${prefix}: ${route.label || "route"} must connect to at least one next step`);
      }
    }
  }
  return [...new Set(issues)];
}
