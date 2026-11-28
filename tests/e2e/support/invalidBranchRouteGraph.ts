import { branchRouteHandle } from "@/src/features/authoring";
import { requiredInputGraph } from "./requiredInputGraph";

export const invalidBranchRouteKinds = [
  "duplicate conditional IDs",
  "duplicate fallback ID",
  "empty route ID",
  "blank route ID",
] as const;

export function invalidBranchRouteGraph(kind: typeof invalidBranchRouteKinds[number]) {
  const graph = requiredInputGraph("branch");
  const branch = graph.nodes.find(node => node.type === "branch")!;
  branch.data.input_mapping = { request: { source: "constant", value: "review" } };
  const routes = branch.data.routes!;

  if (kind === "duplicate conditional IDs") {
    routes.splice(1, 0, {
      id: routes[0].id,
      label: "Another match",
      criterion: [{ type: "text", value: "Always matches" }],
    });
  } else if (kind === "duplicate fallback ID") {
    routes[1].id = routes[0].id;
    graph.edges = graph.edges.filter(edge => edge.id !== "fallback");
  } else {
    routes[0].id = kind === "empty route ID" ? "" : " ";
    graph.edges.find(edge => edge.id === "match")!.sourceHandle = branchRouteHandle(routes[0].id);
  }
  return graph;
}
