import { randomUUID } from "node:crypto";
import { test, expect } from "../../fixtures";
import { connectResourceReferenceDatabase } from "../../support/resourceReferenceDatabase";

test.use({ scopeMode: "isolated" });

test("hierarchy deletion RPCs enforce owner RLS and protect direct deletion of Default Project", async ({ scopeHierarchy, testData }) => {
  const defaultProject = await testData.createProject(scopeHierarchy.organization.id, "Default Project", "Default deletion guard", { trackForCleanup: true });
  const database = await connectResourceReferenceDatabase();
  try {
    const owner = (await database.query("SELECT owner_user_id FROM public.organizations WHERE id = $1", [scopeHierarchy.organization.id])).rows[0].owner_user_id;
    await database.query("BEGIN");
    for (const [signature, args] of [
      ["public.delete_project_hierarchy(uuid,boolean)", [scopeHierarchy.project.id, false]],
      ["public.delete_organization_hierarchy(uuid)", [scopeHierarchy.organization.id]],
    ] as const) {
      const permissions = await database.query("SELECT has_function_privilege('anon',$1,'EXECUTE') AS anonymous, p.prosecdef FROM pg_proc p WHERE p.oid = $1::regprocedure", [signature]);
      expect(permissions.rows).toEqual([{ anonymous: false, prosecdef: false }]);
      await database.query("SAVEPOINT unauthorized");
      await database.query("SET LOCAL ROLE authenticated");
      await database.query("SELECT set_config('request.jwt.claim.sub',$1,true)", [randomUUID()]);
      const invocation = signature.startsWith("public.delete_project")
        ? "SELECT public.delete_project_hierarchy($1,$2)" : "SELECT public.delete_organization_hierarchy($1)";
      await expect(database.query(invocation, [...args])).rejects.toMatchObject({ code: "P0002" });
      await database.query("ROLLBACK TO SAVEPOINT unauthorized");
    }
    await database.query("SET LOCAL ROLE authenticated");
    await database.query("SELECT set_config('request.jwt.claim.sub',$1,true)", [owner]);
    await expect(database.query("SELECT public.delete_project_hierarchy($1)", [defaultProject.id]))
      .rejects.toMatchObject({ code: "P2008" });
  } finally {
    await database.query("ROLLBACK");
    await database.end();
  }
});
