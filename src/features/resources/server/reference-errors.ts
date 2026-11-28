import { ResourceDeletionError } from "../errors";
import type { ResourceLink } from "../references";
import { buildProjectHref } from "@/src/features/platform/navigation";

type DatabaseError = { code: string; message: string; details: string };

export function isMissingResourceReferenceError(error: unknown): error is DatabaseError {
  return typeof error === "object" && error !== null && "code" in error && error.code === "P2002";
}

export function throwResourceDeletionConflict(error: DatabaseError, projectId: string, consumerSection: "agents" | "skills") {
  if (error.code === "23503") throw new ResourceDeletionError(409, "Retained releases protect this resource from deletion.");
  if (error.code !== "P2001") return;
  // The deletion trigger returns the blocking consumers from its locked check.
  // Do not re-query after rollback, when those consumers could change again.
  const consumers = (JSON.parse(error.details) as ResourceLink[]).map(consumer => ({
    ...consumer,
    href: buildProjectHref(projectId, consumerSection, consumer.id),
  }));
  throw new ResourceDeletionError(409, error.message, consumers);
}
