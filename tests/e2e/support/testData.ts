import type { Page } from "@playwright/test";
import {
  createDefaultSkillOrchestration,
  type AgentConfig,
  DEFAULT_SKILL_CONFIG,
  type OrchestrationConfig,
  type SkillConfig,
} from "@/src/features/authoring";
import type {
  MCPServerPublicConfig,
} from "@/src/features/capabilities/types";
import type { Organization, Project } from "@/src/features/platform/types";
import {
  playwrightRunFixturePrefixMarker,
  playwrightRunSlug,
} from "./env";

export const scopeSelectionStorageKeys = {
  organizationId: "selectedOrganizationId",
  projectId: "selectedProjectId",
} as const;

export function buildPlaywrightManagedFixtureNamePrefix(
  runSlug: string = playwrightRunSlug
): string {
  return `${playwrightRunFixturePrefixMarker}${runSlug} `;
}

export const playwrightManagedFixtureNamePrefix =
  buildPlaywrightManagedFixtureNamePrefix();

export const playwrightBaselineScope = {
  organization: {
    name: `${playwrightManagedFixtureNamePrefix}Organization`,
    description: "Deterministic scope root for Playwright E2E coverage.",
  },
  project: {
    name: `${playwrightManagedFixtureNamePrefix}Project`,
    description: "Deterministic project for Playwright E2E coverage.",
  },
} as const;

export type BaselineHierarchy = {
  organization: Organization;
  project: Project;
};

export function createConnectedSkillOrchestration(): OrchestrationConfig {
  const orchestration = createDefaultSkillOrchestration();
  orchestration.nodes.push({
    id: "response",
    type: "response",
    position: { x: 360, y: 0 },
    data: {
      label: "Response",
      inputs: [],
      file_exports: [],
    },
  });
  orchestration.edges.push({
    id: "trigger-response",
    type: "shiftEdge",
    source: "trigger",
    target: "response",
    animated: true,
    style: { strokeWidth: 2 },
    data: { shift: 0 },
  });
  return orchestration;
}

export const playwrightBrowserStatePrimedKey =
  "__playwright-browser-state-primed__";

type StudioBrowserStateOptions = {
  hierarchy?: BaselineHierarchy;
};

export function buildSkillFixture(
  projectId: string,
  overrides: Partial<SkillConfig> = {}
): SkillConfig {
  return {
    ...DEFAULT_SKILL_CONFIG,
    ...overrides,
    id: overrides.id || "",
    project_id: projectId,
    name: overrides.name || `${playwrightManagedFixtureNamePrefix}Skill`,
    description:
      overrides.description ||
      "Deterministic Playwright skill fixture for authoring tests.",
    orchestration: overrides.orchestration || createConnectedSkillOrchestration(),
  };
}

export function buildAgentFixture(
  projectId: string,
  overrides: Partial<AgentConfig> = {}
): AgentConfig {
  return {
    id: overrides.id || "",
    project_id: projectId,
    name: overrides.name || `${playwrightManagedFixtureNamePrefix}Agent`,
    description:
      overrides.description ||
      "Deterministic Playwright agent fixture for authoring tests.",
    skills: overrides.skills || [],
    skill_releases: overrides.skill_releases || [],
    model: overrides.model ?? null,
    tags: overrides.tags || [],
    system_prompt:
      overrides.system_prompt ||
      "Delegate deterministic work to assigned skills and report the outcome.",
  };
}

export function buildMcpServerFixture(
  projectId: string,
  overrides: Partial<MCPServerPublicConfig> = {}
): Omit<MCPServerPublicConfig, "has_auth_token"> & { auth_token?: string } {
  return {
    id: overrides.id || "",
    project_id: projectId,
    name: overrides.name || `${playwrightManagedFixtureNamePrefix}MCP Server`,
    url: overrides.url || "https://example.com/mcp",
    health_url: overrides.health_url || "",
    auth_type: overrides.auth_type || "none",
    auth_token: undefined,
    custom_header_keys: overrides.custom_header_keys || [],
    status: overrides.status || "Active",
  };
}

export async function primeStudioBrowserState(
  page: Page,
  options: StudioBrowserStateOptions = {}
): Promise<void> {
  await page.addInitScript(
    ({
      hierarchy,
      selectionKeys,
      agentDraftPrefix,
      skillDraftPrefix,
      primedKey,
    }: {
      hierarchy?: {
        organizationId: string;
        projectId: string;
      };
      selectionKeys: typeof scopeSelectionStorageKeys;
      agentDraftPrefix: string;
      skillDraftPrefix: string;
      primedKey: string;
    }) => {
      try {
        const hasPrimedBrowserState =
          window.sessionStorage.getItem(primedKey) === "true";

        if (!hasPrimedBrowserState) {
          for (const key of Object.keys(window.localStorage)) {
            if (
              key.startsWith(agentDraftPrefix) ||
              key.startsWith(skillDraftPrefix)
            ) {
              window.localStorage.removeItem(key);
            }
          }

          if (hierarchy) {
            window.localStorage.setItem(
              selectionKeys.organizationId,
              hierarchy.organizationId
            );
            window.localStorage.setItem(
              selectionKeys.projectId,
              hierarchy.projectId
            );
          }

          window.sessionStorage.setItem(primedKey, "true");
        }
      } catch {
        // Ignore non-window documents like about:blank; the script will rerun on app navigations.
      }
    },
    {
      hierarchy: options.hierarchy
        ? {
            organizationId: options.hierarchy.organization.id,
            projectId: options.hierarchy.project.id,
          }
        : undefined,
      selectionKeys: scopeSelectionStorageKeys,
      agentDraftPrefix: "agent-draft:",
      skillDraftPrefix: "skill-draft:",
      primedKey: playwrightBrowserStatePrimedKey,
    }
  );
}
