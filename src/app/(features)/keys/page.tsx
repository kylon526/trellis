import { Suspense } from "react";
import { ProjectCatalogLoading } from "@/src/features/resources/ui";
import { KeysPage } from "@/src/features/apps/ui";
import { ProjectEntryRoute } from "@/src/features/platform";
export default function Page() {
  return <Suspense fallback={<ProjectCatalogLoading section="keys" label="Opening project…" />}><ProjectEntryRoute><KeysPage /></ProjectEntryRoute></Suspense>;
}
