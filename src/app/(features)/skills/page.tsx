import { Suspense } from "react";
import { ProjectCatalogLoading } from "@/src/features/resources/ui";
import { SkillsCatalogPage } from "@/src/features/authoring/skills";
import { ProjectEntryRoute } from "@/src/features/platform";

export default function Page() {
  return <Suspense fallback={<ProjectCatalogLoading section="skills" label="Opening project…" />}>
    <ProjectEntryRoute><SkillsCatalogPage /></ProjectEntryRoute>
  </Suspense>;
}
