import { runApp } from "@/src/features/apps/runtime";
export const runtime = "nodejs";
export const maxDuration = 300;
export async function POST(req: Request, { params }: { params: Promise<{ appId: string; entryPointId: string }> }) {
  const { appId, entryPointId } = await params;
  return runApp(req, appId, entryPointId);
}
