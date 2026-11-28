import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { test, expect } from "@playwright/test";
import { connectResourceReferenceDatabase } from "../../support/resourceReferenceDatabase";

const migrations = [
  "20261020115000_mcp_header_upgrade_preflight.sql",
  "20261020120000_immutable_mcp_connections.sql",
  "20261020121000_shared_mcp_credentials.sql",
];

for (const [kind, headers] of [
  ["reserved authentication header", [{ key: "Authorization", required: true }]],
  ["duplicate header names", [{ key: "X-Scope", required: true }, { key: "x-scope", required: false }]],
] as const) {
  test(`credential upgrade rejects a ${kind} before freezing data and succeeds after repair`, async () => {
    const database = await connectResourceReferenceDatabase();
    const schema = `mcp_upgrade_${randomUUID().replaceAll("-", "")}`;
    const connectionId = randomUUID();
    const projectId = randomUUID();
    const token = "test-only-upgrade-credential";
    try {
      await database.query("BEGIN");
      // Recreate the pre-upgrade connection shape in a transaction-owned schema.
      // Actual migration SQL runs unchanged except for its public schema target.
      await database.query(`CREATE SCHEMA ${schema};
        CREATE TABLE ${schema}.mcp_servers (
          id uuid PRIMARY KEY, project_id uuid NOT NULL, name text NOT NULL,
          url text NOT NULL, health_url text, auth_type text NOT NULL,
          auth_token text, custom_header_keys jsonb NOT NULL DEFAULT '[]', status text NOT NULL
        );
        CREATE FUNCTION ${schema}.current_user_owns_project(uuid) RETURNS boolean
          LANGUAGE sql AS 'SELECT false';`);
      await database.query(`INSERT INTO ${schema}.mcp_servers
        (id,project_id,name,url,auth_type,auth_token,custom_header_keys,status)
        VALUES ($1,$2,'Existing connection','https://example.com/mcp','bearer',$3,$4,'Active')`,
      [connectionId, projectId, token, JSON.stringify(headers)]);
      const sql = await Promise.all(migrations.map(async file =>
        (await readFile(`supabase/migrations/${file}`, "utf8")).replaceAll("public.", `${schema}.`)));
      const before = (await database.query(`SELECT * FROM ${schema}.mcp_servers`)).rows;
      await database.query("SAVEPOINT preflight");
      await expect(database.query(sql[0])).rejects.toMatchObject({
        code: "P2007", message: expect.stringContaining("MCP_HEADER_UPGRADE_REQUIRED"),
        detail: expect.stringContaining(connectionId),
      });
      await database.query("ROLLBACK TO SAVEPOINT preflight");
      expect((await database.query(`SELECT * FROM ${schema}.mcp_servers`)).rows).toEqual(before);
      expect((await database.query(`SELECT tgname FROM pg_trigger
        WHERE tgrelid = '${schema}.mcp_servers'::regclass AND NOT tgisinternal`)).rows).toEqual([]);
      // The failure occurs before immutability: repairing the definition remains possible.
      await database.query(`UPDATE ${schema}.mcp_servers SET custom_header_keys = $1 WHERE id = $2`,
        [JSON.stringify([{ key: "X-Scope", required: true }]), connectionId]);
      for (const migration of sql) await database.query(migration);
      const migrated = (await database.query(`SELECT * FROM ${schema}.mcp_servers`)).rows[0];
      expect(migrated).toMatchObject({ id: connectionId, project_id: projectId, has_auth_token: true,
        custom_header_keys: [{ key: "X-Scope", required: true, source: "runtime" }] });
      expect(Number(migrated.credential_generation)).toBe(1);
      expect(migrated).not.toHaveProperty("auth_token");
      const vault = await database.query(`SELECT s.decrypted_secret::jsonb->>'auth_token' = $2 AS preserved,
        position($2 in v.secret) = 0 AS encrypted
        FROM ${schema}.mcp_connection_credentials c JOIN vault.decrypted_secrets s ON s.id = c.vault_secret_id
        JOIN vault.secrets v ON v.id = c.vault_secret_id WHERE c.connection_id = $1`, [connectionId, token]);
      expect(vault.rows).toEqual([{ preserved: true, encrypted: true }]);
      await expect(database.query(`UPDATE ${schema}.mcp_servers SET name = 'Changed' WHERE id = $1`, [connectionId]))
        .rejects.toMatchObject({ code: "P2003" });
    } finally {
      await database.query("ROLLBACK");
      await database.end();
    }
  });
}
