import { SkillEditorPage } from "@/src/features/authoring/skills";

export default function Page({ params }: { params: Promise<{ projectId: string; id: string }> }) {
  return <SkillEditorPage params={params} />;
}
