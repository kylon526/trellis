import { test, expect } from "../../fixtures";
import { playwrightBaseURL } from "../../support/env";
import { seedInvalidResourceReferences } from "../../support/resourceReferenceDatabase";

test.use({ scopeMode: "isolated" });

test("retired invocation paths never authorize sessions or global bearer tokens", async ({ authenticatedPage, browser }) => {
  const anonymous = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  try {
    for (const resource of ["agents", "skills"]) {
      const path = `/api/${resource}/00000000-0000-4000-8000-000000000000/run`;
      for (const client of [authenticatedPage.request, anonymous.request]) {
        for (const headers of [{} as Record<string, string>, { authorization: "Bearer retired-global-token" }]) {
          const response = await client.post(`${playwrightBaseURL}${path}`, { headers, data: { threadId: "retired", input: "test" } });
          expect(response.status()).toBe(410);
          expect((await response.json()).error.code).toBe("INVOCATION_API_RETIRED");
        }
      }
    }
  } finally { await anonymous.close(); }
});

test("session-only working Agent simulation still rejects missing attachments before model execution", async ({ authenticatedPage, testData, scopeHierarchy }) => {
  const agent = { ...await testData.createNamespacedAgent("missing-attached-skill"), skills: ["00000000-0000-4000-8000-000000000001"] };
  await seedInvalidResourceReferences(scopeHierarchy.project.id, { kind: "agent", id: agent.id, skills: agent.skills });
  const simulated = await authenticatedPage.request.post("/api/agents/simulate", {
    headers: { origin: playwrightBaseURL }, data: { config: agent, thread_id: "missing-skill", input: "test" },
  });
  expect(simulated.status()).toBe(400);
  expect((await simulated.json()).error).toMatch(/Attached Skill .* is missing/);
});
