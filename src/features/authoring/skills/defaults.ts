import type { SkillConfig } from "../types";
import type { OrchestrationConfig } from "../manifest-types";
import { createDefaultModelConfig } from "../model-config";

export function createDefaultSkillOrchestration(): OrchestrationConfig {
  return {
    nodes: [
      {
        id: "trigger",
        type: "trigger",
        position: { x: 0, y: 0 },
        data: {
          label: "Trigger",
          expected_payload: {},
          initialization_mapping: {},
        },
      },
    ],
    edges: [],
    viewport: { x: 0, y: 0, zoom: 1 },
    editor: { dataConnections: [] },
  };
}

export const DEFAULT_SKILL_CONFIG: SkillConfig = {
  id: "",
  project_id: "",
  name: "",
  description: "",
  tags: [],
  model: createDefaultModelConfig(),
  mcp_servers: [],
  system_prompt: "",
  state_schema: {},
  persistence: undefined,
  orchestration: createDefaultSkillOrchestration(),
};
