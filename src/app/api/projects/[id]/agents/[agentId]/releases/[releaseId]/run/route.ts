import { runResourceRelease } from "@/src/features/execution/releases";
export const runtime = "nodejs";
export const maxDuration = 60;
export async function POST(req: Request, context: { params: Promise<{ id: string; agentId: string; releaseId: string }> }) {
  const { id: projectId, agentId: resourceId, releaseId } = await context.params;
  return runResourceRelease(req, { projectId, kind: "agent", resourceId, releaseId });
}
