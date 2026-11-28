import { AgentEditorPage } from "@/src/features/authoring/agents";

export default function Page({ params }: { params: Promise<{ projectId: string; id: string }> }) {
  return <AgentEditorPage params={params} />;
}
