import { runApp } from "@/src/features/apps/runtime";
export const runtime = "nodejs";
export const maxDuration = 300;
/** `releaseId` is the release version (`v2`) or its release ID. */
export async function POST(req: Request, { params }: { params: Promise<{ appId: string; releaseId: string; entryPointId: string }> }) {
  const { appId, releaseId, entryPointId } = await params;
  return runApp(req, appId, entryPointId, releaseId);
}
