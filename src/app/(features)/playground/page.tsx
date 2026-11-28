import { Suspense } from "react";
import { ProjectCatalogLoading } from "@/src/features/resources/ui";
import { PlaygroundPage } from "@/src/features/execution/sandbox";
import { ProjectEntryRoute } from "@/src/features/platform";

export default function Page() {
  return <Suspense fallback={<ProjectCatalogLoading section="playground" label="Opening project…" />}>
    <ProjectEntryRoute><PlaygroundPage /></ProjectEntryRoute>
  </Suspense>;
}
