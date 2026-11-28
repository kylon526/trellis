import type {
  CompiledManifestShape,
} from "./manifest-types";
import type { SkillConfig } from "./types";

type RedactableServerConfig = {
  auth_token?: unknown;
  [key: string]: unknown;
};

type RedactableManifest = CompiledManifestShape<
  unknown,
  RedactableServerConfig
>;

export function sanitizeCompiledManifest<
  T extends CompiledManifestShape | undefined,
>(manifest: T): T {
  if (!manifest?.resolved_mcp_servers) {
    return manifest;
  }

  const sanitizedServers = Object.fromEntries(
    Object.entries(manifest.resolved_mcp_servers).map(
      ([serverId, serverConfig]) => {
        if (!serverConfig || typeof serverConfig !== "object") {
          return [serverId, serverConfig];
        }

        const rest = { ...(serverConfig as RedactableServerConfig) };
        delete rest.auth_token;
        return [serverId, rest];
      }
    )
  );

  return {
    ...(manifest as RedactableManifest),
    resolved_mcp_servers: sanitizedServers,
  } as T;
}

export function sanitizeSkillConfigForResponse<T extends SkillConfig>(
  skill: T
): T {
  return {
    ...skill,
    compiled_manifest: sanitizeCompiledManifest(skill.compiled_manifest),
  };
}
