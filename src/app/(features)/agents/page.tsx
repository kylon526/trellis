import { Suspense } from "react";
import { ProjectCatalogLoading } from "@/src/features/resources/ui";
import { AgentsCatalogPage } from "@/src/features/authoring/agents";
import { ProjectEntryRoute } from "@/src/features/platform";

export default function Page() {
  return <Suspense fallback={<ProjectCatalogLoading section="agents" label="Opening project…" />}>
    <ProjectEntryRoute><AgentsCatalogPage /></ProjectEntryRoute>
  </Suspense>;
}
