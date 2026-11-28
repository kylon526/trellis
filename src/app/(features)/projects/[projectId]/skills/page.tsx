import { Suspense } from "react";
import { ProjectCatalogLoading } from "@/src/features/resources/ui";
import { SkillsCatalogPage } from "@/src/features/authoring/skills";

export default function Page() {
  return <Suspense fallback={<ProjectCatalogLoading section="skills" />}><SkillsCatalogPage /></Suspense>;
}
