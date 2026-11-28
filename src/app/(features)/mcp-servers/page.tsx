import { Suspense } from "react";
import { ProjectCatalogLoading } from "@/src/features/resources/ui";
import { McpServersDashboardPage } from "@/src/features/capabilities/mcp-servers";
import { ProjectEntryRoute } from "@/src/features/platform";

export default function Page() {
  return <Suspense fallback={<ProjectCatalogLoading section="mcp-servers" label="Opening project…" />}>
    <ProjectEntryRoute><McpServersDashboardPage /></ProjectEntryRoute>
  </Suspense>;
}
