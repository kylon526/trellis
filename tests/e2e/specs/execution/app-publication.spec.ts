import { randomUUID } from "node:crypto";
import { test, expect } from "../../fixtures";
import { DEFAULT_SKILL_CONFIG } from "@/src/features/authoring";
import { prepareSkillRelease } from "@/src/features/authoring/releases/skill-releases";
import type { WorkingSkill, SkillRelease } from "@/src/features/authoring/releases/types";
import type { AppRelease } from "@/src/features/apps/types";
import { runApp } from "@/src/features/apps/runtime";
import { fakeReleaseNoteDrafts } from "../../support/releaseDrafts";
import { connectResourceReferenceDatabase } from "../../support/resourceReferenceDatabase";
import { createConnectedSkillOrchestration } from "../../support/testData";

test.use({ scopeMode: "isolated" });

test("publication preserves V1/V2, key grants, preview behavior, and independent credential administration", async ({ authenticatedPage: page, playwright, testData, scopeHierarchy }) => {
  const projectId = scopeHierarchy.project.id;
  await page.goto(`/projects/${projectId}/apps`);
  const origin = new URL(page.url()).origin, headers = { Origin: origin };
  const anonymous = await playwright.request.newContext({ baseURL: origin });
  const database = await connectResourceReferenceDatabase();
  const skill = await testData.createNamespacedSkill("production-app");
  try {
    const saved = await testData.getSkill(projectId, skill.id), resourceRoute = `/api/projects/${projectId}/skills/${skill.id}/releases`;
    const first = (await (await page.request.post(resourceRoute, { data: { expectedRevision: saved.draft_revision } })).json()).release;
    const second = (await (await page.request.post(resourceRoute, { data: { expectedRevision: saved.draft_revision } })).json()).release;
    const { app, previewCredential } = await (await page.request.post(`/api/projects/${projectId}/apps`, { headers, data: { name: "Production App" } })).json();
    const author = `/api/projects/${projectId}/apps/${app.id}`;
    const points = (release: string) => [{ id: "lookup", kind: "skill", release_id: release }, { id: "other", kind: "skill", release_id: release }];
    const save = (revision: number, release: string) => page.request.patch(author, { headers, data: { name: app.name, expectedRevision: revision, composition: { entry_points: points(release) } } });
    const publish = (revision: number) => page.request.post(`${author}/releases`, { headers, data: { expectedRevision: revision, changelog: `Revision ${revision}`, releaseNotes: "Reviewed" } });
    expect((await save(1, first.id)).status()).toBe(200);
    const createdV1 = await publish(2); expect(createdV1.status()).toBe(201);
    const v1: AppRelease = (await createdV1.json()).release;
    expect(v1.version).toBe(1);
    expect((await createdV1.json()).endpoint).toBe(`/api/apps/${app.id}/releases/v1/{entryPointId}/run`);
    const keyRoute = `${author}/releases/${v1.id}/keys`;
    const createKey = (route: string, label: string, allowedEntryPointIds = ["lookup"]) => page.request.post(route, { headers, data: { label, allowedEntryPointIds } });
    const key1 = await (await createKey(keyRoute, "Client one")).json();
    expect((await createKey(keyRoute, "Unknown", ["absent"])).status()).toBe(403);
    const invoke = (releaseId: string, credential: string, entry = "lookup", threadId = randomUUID()) => anonymous.post(`/api/apps/${app.id}/releases/${releaseId}/${entry}/run`, { headers: { Authorization: `Bearer ${credential}` }, data: { threadId, input: {} } });
    expect((await invoke(v1.id, key1.credential)).status()).toBe(200);
    expect((await invoke(v1.id, key1.credential, "other")).status()).toBe(403);
    expect((await invoke(v1.id, previewCredential)).status()).toBe(403);
    expect((await anonymous.post(`/api/apps/${app.id}/preview/lookup/run`, { headers: { Authorization: `Bearer ${key1.credential}` }, data: { threadId: randomUUID(), input: {} } })).status()).toBe(403);
    expect((await save(2, second.id)).status()).toBe(200);
    expect((await publish(2)).status()).toBe(409);
    const v2: AppRelease = (await (await publish(3)).json()).release;
    expect(v2.version).toBe(2);
    const listed = (await (await page.request.get(`/api/projects/${projectId}/apps`)).json()).apps.find((item: { id: string }) => item.id === app.id);
    expect(listed).toMatchObject({ composition_revision: 3, latest_release: { version: 2, source_composition_revision: 3 } });
    const key2 = await (await createKey(`${author}/releases/${v2.id}/keys`, "Client two")).json();
    expect((await (await invoke(v1.id, key1.credential)).json()).target.resourceReleaseId).toBe(first.id);
    expect((await (await invoke(v2.id, key2.credential)).json()).target.resourceReleaseId).toBe(second.id);
    expect((await invoke(v2.id, key1.credential)).status()).toBe(403);
    // Versions resolve to the exact release a key is bound to.
    expect((await (await invoke("v1", key1.credential)).json()).target).toMatchObject({ appReleaseId: v1.id, version: 1, resourceReleaseId: first.id });
    expect((await invoke("v2", key1.credential)).status()).toBe(403);
    expect((await invoke("v9", key1.credential)).status()).toBe(403);
    expect((await invoke("v0", key1.credential)).status()).toBe(400);
    expect((await invoke("v1", previewCredential)).status()).toBe(403);
    expect((await (await anonymous.post(`/api/apps/${app.id}/preview/lookup/run`, { headers: { Authorization: `Bearer ${previewCredential}` }, data: { threadId: randomUUID(), input: {} } })).json()).target.resourceReleaseId).toBe(second.id);
    // Keys are not replaced in place: revoke, then issue a new key for the same release.
    expect((await page.request.post(`${author}/keys/${key1.key.id}/rotate`, { headers })).status()).toBe(404);
    expect((await page.request.delete(`${author}/keys/${key1.key.id}`, { headers })).status()).toBe(200);
    expect((await invoke(v1.id, key1.credential)).status()).toBe(401);
    const replacement = await (await createKey(keyRoute, "Client one replacement")).json();
    expect(replacement.key.id).not.toBe(key1.key.id);
    expect((await invoke(v1.id, replacement.credential)).status()).toBe(200);
    expect((await invoke(v2.id, key2.credential)).status()).toBe(200);
    expect((await (await page.request.get(`${author}/releases/${v1.id}`)).json()).release).toEqual(v1);
    await expect(database.query("UPDATE public.app_releases SET release_notes='changed' WHERE id=$1", [v1.id])).rejects.toMatchObject({ code: "P2004" });
    await expect(database.query("UPDATE public.app_api_keys SET app_release_id=$2 WHERE id=$1", [key2.key.id, v1.id])).rejects.toMatchObject({ code: "P2004" });
    const concurrent = await Promise.all([publish(3), publish(3)]);
    expect(concurrent.map(response => response.status())).toEqual([201, 201]);
    expect((await Promise.all(concurrent.map(async response => (await response.json()).release.version))).sort()).toEqual([3, 4]);
    const grants = await database.query(`SELECT has_table_privilege('authenticated','public.app_api_keys','SELECT') AS keys,
      has_table_privilege('authenticated','public.app_releases','INSERT') AS forge,
      has_function_privilege('authenticated','public.create_app_release(uuid,uuid,uuid,bigint,jsonb,text,text,text)','EXECUTE') AS publish,
      has_function_privilege('authenticated','public.claim_app_run(uuid,text,uuid,text,uuid,uuid,uuid,bigint,text,text,uuid,text,text,text,uuid,uuid)','EXECUTE') AS claim`);
    expect(grants.rows[0]).toEqual({ keys: false, forge: false, publish: false, claim: false });
    await fakeReleaseNoteDrafts(page);
    await page.goto(`/projects/${projectId}/apps/${app.id}`);
    await page.getByRole("tab", { name: "Releases", exact: true }).click();
    await page.getByRole("navigation", { name: "Release history" }).getByRole("button", { name: /^v1(?!\d)/ }).click();
    await expect(page.getByRole("region", { name: "App releases" })).toContainText("Frozen manifest");
    await expect(page.getByRole("region", { name: "App releases" })).toContainText(`/api/apps/${app.id}/releases/v1/lookup/run`);
    await page.getByRole("link", { name: "Manage keys for v1" }).click();
    const keys = page.getByRole("region", { name: "App keys" });
    await expect(keys).toContainText("Client one replacement");
    await expect(keys).not.toContainText(key2.key.label);
    await page.getByRole("combobox", { name: "Filter by key status" }).selectOption("all");
    await expect(keys.getByRole("listitem").filter({ hasText: key1.key.display_prefix })).toContainText("Revoked");
    // Search matches key labels, App names, and allowed entry points, combined with the other filters.
    await page.getByRole("combobox", { name: "Filter by key scope" }).selectOption("");
    const search = page.getByRole("searchbox", { name: "Search keys" });
    await search.fill("replacement");
    await expect(keys.getByRole("listitem")).toHaveCount(1);
    await expect(keys).toContainText("Client one replacement");
    await search.fill("lookup");
    await expect(keys.getByRole("listitem")).toHaveCount(3);
    await expect(keys.getByRole("listitem").filter({ hasText: "Preview credential" })).toHaveCount(0);
    await search.fill(app.name);
    await expect(keys.getByRole("listitem")).toHaveCount(4);
    await search.fill("no such key");
    await expect(page.getByRole("status").filter({ hasText: "No keys match your search" })).toBeVisible();
    await page.getByRole("button", { name: "Clear search" }).click();
    await expect(search).toHaveValue("");
    await expect(keys.getByRole("listitem")).toHaveCount(4);
  } finally {
    await anonymous.dispose();
    await database.query("DELETE FROM public.app_runtime_contexts WHERE project_id=$1", [projectId]);
    await database.query("DELETE FROM public.app_api_keys WHERE project_id=$1", [projectId]);
    await database.query("DELETE FROM public.app_releases WHERE project_id=$1", [projectId]);
    await database.query("DELETE FROM public.apps WHERE project_id=$1", [projectId]);
    await database.query("DELETE FROM public.skill_releases WHERE project_id=$1 AND skill_id=$2", [projectId, skill.id]);
    await database.end();
  }
});

test("V1 and V2 dispatch current shared MCP credentials without discovery or snapshot changes", async ({ authenticatedPage: page, testData, scopeHierarchy }) => {
  const projectId = scopeHierarchy.project.id;
  await page.goto(`/projects/${projectId}/apps`);
  const origin = new URL(page.url()).origin, headers = { Origin: origin };
  const database = await connectResourceReferenceDatabase();
  const originalFetch = globalThis.fetch;
  const serverResponse = await page.request.post("/api/mcp-servers", { data: { project_id: projectId,
    name: testData.buildNamespacedName("app-shared-rotation"), url: "https://8.8.8.8/mcp", auth_type: "bearer", auth_token: "app-test-generation-1", custom_header_keys: [] } });
  expect(serverResponse.status()).toBe(200);
  const server = (await serverResponse.json()).server;
  const skill = await testData.createNamespacedSkill("app-mcp-dispatch");
  const seen: string[] = [], methods: string[] = [];
  globalThis.fetch = async (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url === server.url) {
      const request = JSON.parse(String(init?.body));
      methods.push(request.method); seen.push(new Headers(init?.headers).get("Authorization") ?? "");
      return Response.json({ jsonrpc: "2.0", id: request.id, result: { structuredContent: {} } });
    }
    return originalFetch(input, init);
  };
  try {
    // Real local schema, Vault, publication, context claims, and executor. Only the
    // upstream MCP transport is intercepted; no public service is contacted.
    const graph = createConnectedSkillOrchestration();
    const trigger = graph.nodes.find(node => node.type === "trigger")!, response = graph.nodes.find(node => node.type === "response")!;
    graph.nodes = [trigger, { id: "lookup", type: "mcp_node", position: { x: 100, y: 100 }, data: { label: "Lookup", serverId: server.id, toolName: "lookup" } }, response];
    graph.edges = [{ id: "start", source: trigger.id, target: "lookup" }, { id: "finish", source: "lookup", target: response.id }];
    await database.query("UPDATE public.skills SET orchestration=$2 WHERE id=$1", [skill.id, graph]);
    const source = await testData.getSkill(projectId, skill.id) as WorkingSkill;
    const prepared = await prepareSkillRelease(source, [server], async () => [{ name: "lookup", inputSchema: { type: "object", properties: {} } }]);
    const owner = (await database.query("SELECT o.owner_user_id FROM public.projects p JOIN public.organizations o ON o.id=p.organization_id WHERE p.id=$1", [projectId])).rows[0].owner_user_id;
    const frozen: SkillRelease = (await database.query("SELECT public.create_skill_release($1,$2,$3,$4,$5,$6,$7,$8,'','') AS release",
      [projectId, skill.id, owner, source.draft_revision, prepared.source, prepared.manifest, prepared.hash, [server.id]])).rows[0].release;
    const { app } = await (await page.request.post(`/api/projects/${projectId}/apps`, { headers, data: { name: "MCP production App" } })).json();
    const author = `/api/projects/${projectId}/apps/${app.id}`;
    expect((await page.request.patch(author, { headers, data: { name: app.name, expectedRevision: 1, composition: { entry_points: [{ id: "lookup", kind: "skill", release_id: frozen.id }] } } })).status()).toBe(200);
    const publish = async () => (await (await page.request.post(`${author}/releases`, { headers, data: { expectedRevision: 2 } })).json()).release as AppRelease;
    const v1 = await publish(), v2 = await publish();
    const key = async (release: AppRelease) => (await (await page.request.post(`${author}/releases/${release.id}/keys`, { headers, data: { label: `Client v${release.version}`, allowedEntryPointIds: ["lookup"] } })).json()).credential as string;
    const token1 = await key(v1), token2 = await key(v2);
    const invoke = async (release: AppRelease, token: string) => {
      const result = await runApp(new Request(`${origin}/api/apps/${app.id}/releases/${release.id}/lookup/run`, { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify({ threadId: randomUUID(), input: {} }) }), app.id, "lookup", release.id);
      expect(result.status, await result.clone().text()).toBe(200);
    };
    await invoke(v1, token1); await invoke(v2, token2);
    expect((await page.request.put(`/api/mcp-servers/${server.id}/credentials?projectId=${projectId}`, { data: { auth_token: "app-test-generation-2" } })).status()).toBe(200);
    await invoke(v1, token1); await invoke(v2, token2);
    expect(methods).toEqual(["tools/call", "tools/call", "tools/call", "tools/call"]);
    expect(seen).toEqual(["Bearer app-test-generation-1", "Bearer app-test-generation-1", "Bearer app-test-generation-2", "Bearer app-test-generation-2"]);
    expect((await (await page.request.get(`${author}/releases/${v1.id}`)).json()).release.content_hash).toBe(v1.content_hash);
    expect((await (await page.request.get(`${author}/releases/${v2.id}`)).json()).release.content_hash).toBe(v2.content_hash);
    expect(JSON.stringify(v1)).not.toContain("app-test-generation-");
  } finally {
    globalThis.fetch = originalFetch;
    await database.query("DELETE FROM public.app_runtime_contexts WHERE project_id=$1", [projectId]);
    await database.query("DELETE FROM public.app_api_keys WHERE project_id=$1", [projectId]);
    await database.query("DELETE FROM public.app_releases WHERE project_id=$1", [projectId]);
    await database.query("DELETE FROM public.apps WHERE project_id=$1", [projectId]);
    await database.query("DELETE FROM public.skill_releases WHERE project_id=$1 AND skill_id=$2", [projectId, skill.id]);
    await database.query("UPDATE public.skills SET orchestration=$2 WHERE id=$1", [skill.id, DEFAULT_SKILL_CONFIG.orchestration]);
    await database.end();
    await page.request.delete(`/api/mcp-servers/${server.id}?projectId=${projectId}`);
  }
});
