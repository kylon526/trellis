import { runResourceRelease } from "@/src/features/execution/releases";
export const runtime = "nodejs";
export const maxDuration = 60;
export async function POST(req: Request, context: { params: Promise<{ id: string; skillId: string; releaseId: string }> }) {
  const { id: projectId, skillId: resourceId, releaseId } = await context.params;
  return runResourceRelease(req, { projectId, kind: "skill", resourceId, releaseId });
}
