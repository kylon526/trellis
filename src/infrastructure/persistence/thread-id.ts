function sanitizeScopeSegment(value: string) {
  return value.trim().replace(/[^a-zA-Z0-9_-]+/g, "_");
}

export function buildScopedThreadId({
  principalId,
  projectId,
  threadId,
}: {
  principalId: string;
  projectId: string;
  threadId: string;
}) {
  const principalScope = sanitizeScopeSegment(principalId);
  const projectScope = sanitizeScopeSegment(projectId);
  return `principal:${principalScope}:project:${projectScope}:thread:${threadId}`;
}
