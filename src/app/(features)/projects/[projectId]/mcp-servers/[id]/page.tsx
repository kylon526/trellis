import { McpServerEditorPage } from "@/src/features/capabilities/mcp-servers";

export default function Page({ params }: { params: Promise<{ projectId: string; id: string }> }) {
  return <McpServerEditorPage params={params} />;
}
