import { Suspense } from "react";
import { ProjectCatalogLoading } from "@/src/features/resources/ui";
import { AppsPage } from "@/src/features/apps/ui";
import { ProjectEntryRoute } from "@/src/features/platform";
export default function Page() {
  return <Suspense fallback={<ProjectCatalogLoading section="apps" label="Opening project…" />}><ProjectEntryRoute><AppsPage /></ProjectEntryRoute></Suspense>;
}
