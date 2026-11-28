import { Suspense } from "react";
import { ProjectCatalogLoading } from "@/src/features/resources/ui";
import { KeysPage } from "@/src/features/apps/ui";
export default function Page() {
  return <Suspense fallback={<ProjectCatalogLoading section="keys" />}><KeysPage /></Suspense>;
}
