import { Suspense } from "react";
import { ProjectCatalogLoading } from "@/src/features/resources/ui";
import { McpServersDashboardPage } from "@/src/features/capabilities/mcp-servers";

export default function Page() {
  return <Suspense fallback={<ProjectCatalogLoading section="mcp-servers" />}><McpServersDashboardPage /></Suspense>;
}
