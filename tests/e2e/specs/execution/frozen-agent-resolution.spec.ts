import { test, expect } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { DEFAULT_SKILL_CONFIG } from "@/src/features/authoring";
import { prepareSkillRelease } from "@/src/features/authoring/releases/skill-releases";
import { prepareAgentRelease } from "@/src/features/authoring/releases/agent-releases";
import type { AgentRelease, SkillRelease, WorkingAgent, WorkingSkill } from "@/src/features/authoring/releases/types";
import { resolveResourceRelease } from "@/src/features/execution/releases/resolve";

test("Agent runtime resolution loads only its pinned Skill snapshots after working definitions change", async () => {
  const projectId = "11111111-1111-4111-8111-111111111111";
  const source: WorkingSkill = { ...structuredClone(DEFAULT_SKILL_CONFIG), project_id: projectId, id: "22222222-2222-4222-8222-222222222222",
    name: "Original Skill", description: "Original capability", draft_revision: 1, next_release_version: 1 };
  const prepared = await prepareSkillRelease(source, []);
  const skill: SkillRelease = { id: "33333333-3333-4333-8333-333333333333", project_id: projectId, skill_id: source.id,
    version: 1, source_revision: 1, snapshot_schema_version: 1, compiler_contract_version: 1,
    content_hash: prepared.hash, source_json: prepared.source, execution_manifest_json: prepared.manifest,
    created_at: "2026-10-20T00:00:00Z", created_by: "44444444-4444-4444-8444-444444444444", changelog: "", release_notes: "" };
  const working: WorkingAgent = { id: "55555555-5555-4555-8555-555555555555", project_id: projectId, name: "Original Agent", description: "",
    system_prompt: "Original behavior", skills: [source.id], skill_releases: [{ skill_id: source.id, skill_release_id: skill.id }],
    draft_revision: 1, next_release_version: 1 };
  const captured = prepareAgentRelease(working, [skill]);
  const agent: AgentRelease = { id: "66666666-6666-4666-8666-666666666666", project_id: projectId, agent_id: working.id,
    version: 1, source_revision: 1, snapshot_schema_version: 1, content_hash: captured.hash, snapshot_json: captured.snapshot,
    created_at: skill.created_at, created_by: skill.created_by, changelog: "", release_notes: "" };
  source.description = "Changed working capability";
  working.system_prompt = "Changed working behavior";
  working.skills = [];
  const reads: string[] = [];
  const client = createClient("http://127.0.0.1:54321", "test-only-no-network", { auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: async input => {
      const url = new URL(input instanceof Request ? input.url : String(input));
      expect(url.searchParams.get("project_id")).toBe(`eq.${projectId}`);
      reads.push(url.pathname);
      if (url.pathname.endsWith("/agent_releases")) return Response.json([agent]);
      if (url.pathname.endsWith("/skill_releases")) {
        expect(url.searchParams.get("id")).toBe(`eq.${skill.id}`);
        return Response.json([skill]);
      }
      throw new Error("Runtime tried to load a mutable working dependency.");
    } } });
  const resolved = await resolveResourceRelease(client, projectId, "agent", agent.agent_id, agent.id);
  expect(reads).toEqual(["/rest/v1/agent_releases", "/rest/v1/skill_releases"]);
  expect(resolved.skills[0].description).toBe("Original capability");
  expect(resolved.agent!.snapshot_json.model_profiles.default.system_prompt).toContain("Original behavior");
  expect(resolved.manifests[source.id]).toEqual(skill.execution_manifest_json);
  expect(resolved.agent!.snapshot_json.skill_bindings[0].skill_release_id).toBe(skill.id);
  skill.snapshot_schema_version = 2;
  await expect(resolveResourceRelease(client, projectId, "agent", agent.agent_id, agent.id)).rejects.toMatchObject({ code: "RELEASE_NOT_READY" });
});
