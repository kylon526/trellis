import { test, expect } from "@playwright/test";
import { createDefaultModelConfig, DEFAULT_SKILL_CONFIG } from "@/src/features/authoring";
import { prepareSkillRelease } from "@/src/features/authoring/releases/skill-releases";
import { prepareAgentRelease } from "@/src/features/authoring/releases/agent-releases";
import type { SkillRelease, WorkingAgent, WorkingSkill } from "@/src/features/authoring/releases/types";

test("Agent snapshots freeze explicit Skill releases and complete model/prompt profiles", async () => {
  const source: WorkingSkill = { ...DEFAULT_SKILL_CONFIG, id: "22222222-2222-4222-8222-222222222222", project_id: "11111111-1111-4111-8111-111111111111",
    name: "Frozen Skill", description: "Original capability", draft_revision: 1, next_release_version: 1 };
  const preparedSkill = await prepareSkillRelease(source, []);
  const release: SkillRelease = {
    id: "33333333-3333-4333-8333-333333333333", project_id: source.project_id, skill_id: source.id, version: 1,
    source_revision: 1, snapshot_schema_version: 1, compiler_contract_version: 1, content_hash: preparedSkill.hash,
    created_at: "2026-10-20T00:00:00Z", created_by: "44444444-4444-4444-8444-444444444444", changelog: "", release_notes: "",
    source_json: preparedSkill.source, execution_manifest_json: preparedSkill.manifest,
  };
  const agent: WorkingAgent = {
    id: "55555555-5555-4555-8555-555555555555", project_id: source.project_id, name: "Agent", description: "Original Agent",
    skills: [source.id], skill_releases: [{ skill_id: source.id, skill_release_id: release.id }],
    system_prompt: "Keep these instructions", model: createDefaultModelConfig({ model_name: "gpt-6.1-sol", reasoning_effort: "xhigh" }),
    draft_revision: 3, next_release_version: 1,
  };
  const prepared = prepareAgentRelease(agent, [release]);
  expect(prepared.snapshot.model_profiles.default.config.model_name).toBe("gpt-6.1-sol");
  expect(prepared.snapshot.model_profiles.default.adapter.reasoning.effort).toBe("xhigh");
  expect(prepared.snapshot.model_profiles.fast.adapter.reasoning.effort).toBe("low");
  expect(prepared.snapshot.model_profiles.default.system_prompt).toContain("Original capability");
  expect(prepared.snapshot.final_response.system_prompt).toContain("Keep these instructions");
  expect(prepared.snapshot.final_response.user_template).toContain("{__user_input__}");
  expect(prepared.snapshot.skill_tools[0]).toMatchObject({ skill_id: source.id, skill_release_id: release.id, description: "Original capability" });
  agent.model!.model_name = "gpt-6-luna";
  agent.system_prompt = "Changed instructions";
  release.source_json.description = "Changed capability";
  expect(prepared.snapshot.model_profiles.default.config.model_name).toBe("gpt-6.1-sol");
  expect(prepared.snapshot.source.system_prompt).toBe("Keep these instructions");
  expect(prepared.snapshot.model_profiles.default.system_prompt).toContain("Original capability");
  expect(() => prepareAgentRelease({ ...agent, skill_releases: [] }, [release])).toThrow(/explicit released version/);
  expect(() => prepareAgentRelease(agent, [{ ...release, project_id: "another-project" }])).toThrow(/this Project/);
});
