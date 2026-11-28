import { Suspense } from "react";
import { ProjectCatalogLoading } from "@/src/features/resources/ui";
import { AgentsCatalogPage } from "@/src/features/authoring/agents";

export default function Page() {
  return <Suspense fallback={<ProjectCatalogLoading section="agents" />}><AgentsCatalogPage /></Suspense>;
}
