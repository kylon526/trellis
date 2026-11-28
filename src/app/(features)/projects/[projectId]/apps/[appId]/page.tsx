import { AppEditorPage } from "@/src/features/apps/ui";
export default async function Page({ params }: { params: Promise<{ projectId: string; appId: string }> }) {
  const { projectId, appId } = await params;
  return <AppEditorPage projectId={projectId} appId={appId} />;
}
