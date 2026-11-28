import { randomUUID } from "node:crypto";
import { test, expect } from "../../fixtures";
import { connectResourceReferenceDatabase } from "../../support/resourceReferenceDatabase";

test.use({ scopeMode: "isolated" });

test("release retirement winds down production access by its deadline and leaves other releases and preview untouched", async ({ authenticatedPage: page, playwright, testData, scopeHierarchy }) => {
  const projectId = scopeHierarchy.project.id;
  await page.goto(`/projects/${projectId}/apps`);
  const origin = new URL(page.url()).origin, headers = { Origin: origin };
  const anonymous = await playwright.request.newContext({ baseURL: origin });
  const database = await connectResourceReferenceDatabase();
  const skill = await testData.createNamespacedSkill("retirement");
  try {
    const saved = await testData.getSkill(projectId, skill.id);
    const skillRelease = (await (await page.request.post(`/api/projects/${projectId}/skills/${skill.id}/releases`, { data: { expectedRevision: saved.draft_revision } })).json()).release;
    const { app, previewCredential } = await (await page.request.post(`/api/projects/${projectId}/apps`, { headers, data: { name: "Retirement App" } })).json();
    const author = `/api/projects/${projectId}/apps/${app.id}`;
    expect((await page.request.patch(author, { headers, data: { name: app.name, expectedRevision: 1,
      composition: { entry_points: [{ id: "lookup", kind: "skill", release_id: skillRelease.id }] } } })).status()).toBe(200);
    const publish = async () => (await (await page.request.post(`${author}/releases`, { headers, data: { expectedRevision: 2 } })).json()).release;
    const deadlineRelease = await publish(), revokeRelease = await publish(), immediateRelease = await publish(), expiryRelease = await publish();

    const issue = (releaseId: string, extra: Record<string, unknown> = {}) => page.request.post(`${author}/releases/${releaseId}/keys`,
      { headers, data: { label: `Client ${randomUUID().slice(0, 8)}`, allowedEntryPointIds: ["lookup"], ...extra } });
    const issueKey = async (releaseId: string, extra: Record<string, unknown> = {}) => {
      const response = await issue(releaseId, extra);
      expect(response.status()).toBe(201);
      return await response.json() as { key: { id: string }; credential: string };
    };
    const lifecycle = async (releaseId: string) => (await (await page.request.get(`${author}/releases/${releaseId}/lifecycle`)).json()).lifecycle;
    const retire = (releaseId: string, deadline: Record<string, string> | null) => page.request.post(`${author}/releases/${releaseId}/retirement`, { headers, data: { deadline } });
    const cancel = (releaseId: string) => page.request.delete(`${author}/releases/${releaseId}/retirement`, { headers });
    const revoke = (keyId: string) => page.request.delete(`${author}/keys/${keyId}`, { headers });
    const keyRow = async (keyId: string) => (await database.query("SELECT revoked_at, expires_at FROM public.app_api_keys WHERE id=$1", [keyId])).rows[0];
    const invoke = (releaseId: string, token: string) => anonymous.post(`/api/apps/${app.id}/releases/${releaseId}/lookup/run`,
      { headers: { Authorization: `Bearer ${token}` }, data: { threadId: randomUUID(), input: {} } });
    const expectError = async (response: Awaited<ReturnType<typeof retire>>, status: number, code: string) => {
      expect(response.status()).toBe(status);
      expect((await response.json()).error.code).toBe(code);
    };
    const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
    const deadline = { date: tomorrow, time: "12:00", timeZone: "UTC" };

    // New releases are Published; the standalone availability controls are gone.
    expect(await lifecycle(immediateRelease.id)).toMatchObject({ status: "published", active_key_count: 0, retire_at: null, retired_at: null });
    expect((await page.request.patch(`${author}/releases/${deadlineRelease.id}/lifecycle`, { headers, data: { status: "retired", sunsetAt: null } })).status()).toBe(405);

    // Without active keys (only a revoked one), retirement is immediate and final.
    const revokedOnly = await issueKey(immediateRelease.id);
    expect((await revoke(revokedOnly.key.id)).status()).toBe(200);
    const immediate = await retire(immediateRelease.id, null);
    expect(immediate.status()).toBe(200);
    expect((await immediate.json()).lifecycle).toMatchObject({ status: "retired", active_key_count: 0, retire_at: null });
    expect((await lifecycle(immediateRelease.id)).retired_at).toBeTruthy();
    await expectError(await issue(immediateRelease.id), 409, "APP_RELEASE_RETIRED");
    await expectError(await retire(immediateRelease.id, deadline), 409, "APP_RELEASE_RETIRED");
    await expectError(await cancel(immediateRelease.id), 409, "APP_RELEASE_RETIRED");
    await expectError(await page.request.post(`/api/apps/${app.id}/releases/${immediateRelease.id}/lookup/run`, { headers, data: { threadId: randomUUID(), input: {} } }), 410, "APP_RELEASE_RETIRED");

    // Active keys require a valid future deadline in an explicit timezone.
    const deadlineKey = await issueKey(deadlineRelease.id);
    const laterKey = await issueKey(deadlineRelease.id, { expiresAt: new Date(Date.now() + 3600000).toISOString() });
    expect((await issue(deadlineRelease.id, { expiresAt: new Date(Date.now() - 60000).toISOString() })).status()).toBe(400);
    await expectError(await retire(deadlineRelease.id, null), 422, "RETIREMENT_DEADLINE_REQUIRED");
    await expectError(await retire(deadlineRelease.id, { date: "2020-01-01", time: "00:00", timeZone: "UTC" }), 422, "RETIREMENT_DEADLINE_INVALID");
    await expectError(await retire(deadlineRelease.id, { ...deadline, timeZone: "Mars/Olympus_Mons" }), 400, "INVALID_REQUEST");
    await expectError(await retire(deadlineRelease.id, { ...deadline, time: "noon" }), 400, "INVALID_REQUEST");
    expect(await lifecycle(deadlineRelease.id)).toMatchObject({ status: "published", active_key_count: 2 });

    // Starting retirement blocks issuance and access extensions at once; existing keys keep working.
    // Asia/Kolkata has no daylight saving, so noon is always 06:30 UTC.
    const started = await retire(deadlineRelease.id, { ...deadline, timeZone: "Asia/Kolkata" });
    expect(started.status()).toBe(200);
    const retiring = (await started.json()).lifecycle;
    expect(retiring).toMatchObject({ status: "retiring", retire_time_zone: "Asia/Kolkata", active_key_count: 2, retired_at: null });
    expect(new Date(retiring.retire_at).toISOString()).toBe(new Date(`${tomorrow}T06:30:00Z`).toISOString());
    await expectError(await issue(deadlineRelease.id), 409, "APP_RELEASE_RETIRING");
    await expectError(await retire(deadlineRelease.id, { ...deadline, date: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10) }), 409, "APP_RELEASE_RETIRING");
    expect((await invoke(deadlineRelease.id, deadlineKey.credential)).status()).toBe(200);

    // Cancellation reopens issuance without restoring a revoked key.
    expect((await revoke(laterKey.key.id)).status()).toBe(200);
    const cancelled = await cancel(deadlineRelease.id);
    expect(cancelled.status()).toBe(200);
    expect((await cancelled.json()).lifecycle).toMatchObject({ status: "published", retire_at: null, retire_time_zone: null, active_key_count: 1 });
    expect((await keyRow(laterKey.key.id)).revoked_at).not.toBeNull();
    expect((await invoke(deadlineRelease.id, laterKey.credential)).status()).toBe(401);
    const reopenedKey = await issueKey(deadlineRelease.id);
    await expectError(await cancel(deadlineRelease.id), 409, "APP_RELEASE_NOT_RETIRING");

    // At the deadline, run claims stop immediately and the scheduled job revokes keys and completes retirement.
    expect((await retire(deadlineRelease.id, deadline)).status()).toBe(200);
    const passed = (await database.query("UPDATE public.app_release_lifecycle SET retire_at=now()-interval '1 minute' WHERE app_release_id=$1 RETURNING retire_at", [deadlineRelease.id])).rows[0].retire_at as Date;
    await expectError(await invoke(deadlineRelease.id, deadlineKey.credential), 410, "APP_RELEASE_RETIRED");
    await expect(database.query(`SELECT public.claim_app_run($1,$2,NULL,NULL,$3,$4,$5,2,'lookup','skill',$6,'default',$7,$8,NULL,NULL)`,
      [skillRelease.created_by, `user:${skillRelease.created_by}`, projectId, app.id, deadlineRelease.id, skillRelease.id, deadlineRelease.content_hash, randomUUID()])).rejects.toMatchObject({ code: "P2024" });
    const job = await database.query("SELECT schedule, command, active FROM cron.job WHERE jobname='complete-app-release-retirements'");
    expect(job.rows).toEqual([{ schedule: "* * * * *", command: "SELECT public.complete_app_release_retirements()", active: true }]);
    await database.query("SELECT public.complete_app_release_retirements()");
    const completed = await lifecycle(deadlineRelease.id);
    expect(completed).toMatchObject({ status: "retired", active_key_count: 0 });
    expect(new Date(completed.retired_at).getTime()).toBe(passed.getTime());
    for (const id of [deadlineKey.key.id, reopenedKey.key.id]) expect(new Date((await keyRow(id)).revoked_at).getTime()).toBe(passed.getTime());
    await expectError(await cancel(deadlineRelease.id), 409, "APP_RELEASE_RETIRED");
    await expect(database.query("UPDATE public.app_release_lifecycle SET status='published',retire_at=NULL,retire_time_zone=NULL,retirement_started_at=NULL,retired_at=NULL WHERE app_release_id=$1",
      [deadlineRelease.id])).rejects.toMatchObject({ code: "P2026" });
    // Retained configuration stays available for inspection.
    expect((await (await page.request.get(`${author}/releases/${deadlineRelease.id}`)).json()).release).toEqual(deadlineRelease);

    // Other releases and preview are unaffected by that retirement.
    const expiryKey = await issueKey(expiryRelease.id, { expiresAt: new Date(Date.now() + 3600000).toISOString() });
    expect((await invoke(expiryRelease.id, expiryKey.credential)).status()).toBe(200);
    expect((await anonymous.post(`/api/apps/${app.id}/preview/lookup/run`, { headers: { Authorization: `Bearer ${previewCredential}` }, data: { threadId: randomUUID(), input: {} } })).status()).toBe(200);

    // Retirement completes early once the last key expires.
    expect((await retire(expiryRelease.id, deadline)).status()).toBe(200);
    await database.query("BEGIN");
    try {
      await database.query("SET LOCAL session_replication_role = replica");
      await database.query("UPDATE public.app_api_keys SET expires_at=now()-interval '1 second' WHERE id=$1", [expiryKey.key.id]);
      await database.query("COMMIT");
    } catch (error) { await database.query("ROLLBACK"); throw error; }
    expect((await invoke(expiryRelease.id, expiryKey.credential)).status()).toBe(401);
    const expired = await lifecycle(expiryRelease.id);
    expect(expired).toMatchObject({ status: "retired", active_key_count: 0 });
    expect(new Date(expired.retired_at).getTime()).toBeLessThan(new Date(expired.retire_at).getTime());
    expect((await keyRow(expiryKey.key.id)).revoked_at).toBeNull();

    // The inspector schedules retirement with an explicit deadline; revoking the last key completes it early.
    const revokeKey = await issueKey(revokeRelease.id);
    await page.goto(`/projects/${projectId}/apps/${app.id}?release=${revokeRelease.id}`);
    const panel = page.getByRole("region", { name: "Release retirement" });
    await expect(panel).toContainText("Published");
    await expect(panel).toContainText("1 active production key");
    await panel.getByRole("button", { name: "Retire release" }).click();
    await panel.getByLabel("Retirement date").fill(tomorrow);
    await panel.getByLabel("Retirement time").fill("12:00");
    await panel.getByRole("combobox", { name: "Timezone" }).selectOption("UTC");
    await expect(panel).toContainText(`${tomorrow} 12:00 UTC`);
    await panel.getByRole("button", { name: "Review retirement" }).click();
    const dialog = page.getByRole("dialog", { name: /Schedule retirement of v\d+/ });
    await expect(dialog).toContainText("1 active production key");
    await expect(dialog).toContainText("(UTC)");
    await dialog.getByRole("button", { name: "Start retirement" }).click();
    await expect(panel).toContainText("Retiring");
    await page.goto(`/projects/${projectId}/keys?app=${app.id}&release=${revokeRelease.id}`);
    await page.getByRole("button", { name: "Issue key" }).click();
    const issueDialog = page.getByRole("dialog", { name: "Issue production key" });
    await expect(issueDialog).toContainText("blocked while this release is retiring");
    await expect(issueDialog.getByRole("button", { name: "Issue production key", exact: true })).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(issueDialog).toHaveCount(0);
    await page.goto(`/projects/${projectId}/apps/${app.id}?release=${revokeRelease.id}`);
    expect((await invoke(revokeRelease.id, revokeKey.credential)).status()).toBe(200);
    expect((await revoke(revokeKey.key.id)).status()).toBe(200);
    expect(await lifecycle(revokeRelease.id)).toMatchObject({ status: "retired", active_key_count: 0 });
    await page.reload();
    await expect(page.getByRole("region", { name: "Release retirement" })).toContainText("Retirement is final");

    const foreign = await testData.createProject(scopeHierarchy.organization.id, testData.buildNamespacedName("foreign-retirement"), "", { trackForCleanup: true });
    expect((await page.request.post(`/api/projects/${foreign.id}/apps/${app.id}/releases/${expiryRelease.id}/retirement`, { headers, data: { deadline: null } })).status()).toBe(404);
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

test("issuing a production key from the Keys page reveals the credential once in its own dialog", async ({ authenticatedPage: page, testData, scopeHierarchy }) => {
  const projectId = scopeHierarchy.project.id;
  await page.goto(`/projects/${projectId}/keys`);
  const headers = { Origin: new URL(page.url()).origin };
  const database = await connectResourceReferenceDatabase();
  const skill = await testData.createNamespacedSkill("issue-key");
  try {
    const saved = await testData.getSkill(projectId, skill.id);
    const skillRelease = (await (await page.request.post(`/api/projects/${projectId}/skills/${skill.id}/releases`, { data: { expectedRevision: saved.draft_revision } })).json()).release;
    const { app } = await (await page.request.post(`/api/projects/${projectId}/apps`, { headers, data: { name: "Key Issuance App" } })).json();
    const author = `/api/projects/${projectId}/apps/${app.id}`;
    expect((await page.request.patch(author, { headers, data: { name: app.name, expectedRevision: 1,
      composition: { entry_points: [{ id: "lookup", kind: "skill", release_id: skillRelease.id }] } } })).status()).toBe(200);
    expect((await page.request.post(`${author}/releases`, { headers, data: { expectedRevision: 2 } })).status()).toBe(201);

    await page.goto(`/projects/${projectId}/keys?app=${app.id}`);
    const issueButton = page.getByRole("button", { name: "Issue key" });
    await issueButton.click();
    // The dialog itself takes focus rather than its first field.
    const issueDialog = page.getByRole("dialog", { name: "Issue production key" });
    await expect(issueDialog).toBeFocused();
    await issueDialog.getByLabel("Production key label").fill("Billing service");
    await issueDialog.getByRole("checkbox", { name: "lookup" }).check();
    await issueDialog.getByRole("button", { name: "Issue production key", exact: true }).click();

    await expect(issueDialog).toHaveCount(0);
    const credentialDialog = page.getByRole("dialog", { name: "Production key “Billing service”" });
    await expect(credentialDialog).toBeFocused();
    await expect(credentialDialog).toContainText("shown only once");
    const credential = (await credentialDialog.getByRole("code").innerText()).trim();
    expect(credential).not.toBe("");
    await credentialDialog.getByRole("button", { name: "Done" }).click();

    await expect(credentialDialog).toHaveCount(0);
    await expect(issueButton).toBeFocused();
    await expect(page.getByRole("list", { name: "Key Issuance App keys" })).toContainText("Billing service");
    await expect(page.getByText(credential)).toHaveCount(0);
  } finally {
    await database.query("DELETE FROM public.app_api_keys WHERE project_id=$1", [projectId]);
    await database.query("DELETE FROM public.app_releases WHERE project_id=$1", [projectId]);
    await database.query("DELETE FROM public.apps WHERE project_id=$1", [projectId]);
    await database.query("DELETE FROM public.skill_releases WHERE project_id=$1 AND skill_id=$2", [projectId, skill.id]);
    await database.end();
  }
});
