import type { ReactNode } from "react";
import { ProjectRouteBoundary } from "@/src/features/platform";

export default function ProjectLayout({ children }: { children: ReactNode }) {
  return <ProjectRouteBoundary>{children}</ProjectRouteBoundary>;
}
