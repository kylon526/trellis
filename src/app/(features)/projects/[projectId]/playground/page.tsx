import { Suspense } from "react";
import { ProjectCatalogLoading } from "@/src/features/resources/ui";
import { PlaygroundPage } from "@/src/features/execution/sandbox";

export default function Page() {
  return <Suspense fallback={<ProjectCatalogLoading section="playground" />}><PlaygroundPage /></Suspense>;
}
