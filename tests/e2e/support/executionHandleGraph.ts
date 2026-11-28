import { requiredInputGraph } from "./requiredInputGraph";

export function branchExecutionGraph() {
  const graph = requiredInputGraph("branch");
  graph.nodes.find(node => node.type === "branch")!.data.input_mapping = {
    request: { source: "constant", value: "review" },
  };
  return graph;
}

export function invalidExecutionHandleGraph(direction: "source" | "target") {
  const graph = branchExecutionGraph();
  if (direction === "source") {
    const index = graph.nodes.findIndex(node => node.type === "branch");
    graph.nodes[index] = {
      id: "consumer", type: "interrupt", position: { x: 200, y: 0 },
      data: { label: "Router" },
    };
  }
  graph.edges.filter(edge => edge.source === "consumer").forEach((edge, index) => {
    if (direction === "source") edge.sourceHandle = `invented-output-${index}`;
    else {
      edge.target = "response";
      edge.targetHandle = `invented-input-${index}`;
    }
  });
  return graph;
}
