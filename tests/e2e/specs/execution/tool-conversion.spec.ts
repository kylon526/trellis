import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { test, expect } from "../../fixtures";
import { connectResourceReferenceDatabase } from "../../support/resourceReferenceDatabase";

test("Tool conversion preserves graphs and library records and fails atomically on missing references", async () => {
  const client = await connectResourceReferenceDatabase();
  const schema = `jes1109_${randomUUID().replaceAll("-", "")}`;
  const migration = (await readFile("supabase/migrations/20261013130000_node_owned_tools.sql", "utf8"))
    .replaceAll("public.", `${schema}.`).replace(/^BEGIN;$/m, "").replace(/^COMMIT;$/m, "");
  try {
    await client.query("BEGIN");
    await client.query(`CREATE SCHEMA ${schema};
      CREATE TABLE ${schema}.tools (id text, project_id text, name text, description text, prompt_template text, input_schema jsonb, output_schema jsonb);
      CREATE TABLE ${schema}.skills (id text, project_id text, orchestration jsonb, compiled_manifest jsonb)`);
    const definition = { name: "Tool", description: "Original description", prompt_template: "Original {question}",
      input_schema: { question: "string" }, output_schema: { answer: "string" } };
    await client.query(`INSERT INTO ${schema}.tools VALUES ('tool', 'project', $1, $2, $3, $4, $5),
      ('unused', 'project', 'Unused', '', 'Unused prompt', '{}', '{}')`,
    [definition.name, definition.description, definition.prompt_template, definition.input_schema, definition.output_schema]);
    const graph = { nodes: [
      { id: "first", type: "tool", position: { x: 2, y: 3 }, data: { label: "First", toolId: "tool", input_mapping: { question: "question" }, output_mapping: { answer: "result" } } },
      { id: "second", type: "tool", position: { x: 4, y: 6 }, data: { label: "Second", tool: null, toolId: "tool", custom_instructions: "Keep this" } },
      { id: "server", type: "mcp_node", data: { serverId: "server" } },
    ], edges: [{ id: "edge", source: "first", target: "second" }], viewport: { x: 5, y: 7, zoom: 1 }, editor: { dataConnections: [] } };
    await client.query(`INSERT INTO ${schema}.skills VALUES ('skill', 'project', $1, '{"old":true}')`, [graph]);
    const libraryBefore = (await client.query(`SELECT * FROM ${schema}.tools ORDER BY id`)).rows;
    await client.query(migration);
    const converted = (await client.query(`SELECT * FROM ${schema}.skills`)).rows[0];
    expect(converted.orchestration).toEqual({ ...graph, nodes: graph.nodes.map(node => {
      if (node.type !== "tool") return node;
      const { toolId: removed, ...data } = node.data;
      expect(removed).toBe("tool");
      return { ...node, data: { ...data, tool: definition } };
    }) });
    expect(converted.compiled_manifest).toBeNull();
    expect((await client.query(`SELECT * FROM ${schema}.tools ORDER BY id`)).rows).toEqual(libraryBefore);
    await client.query(`UPDATE ${schema}.skills SET orchestration = jsonb_set(orchestration, '{nodes,0,data,tool,prompt_template}', '"Changed"')`);
    const independent = (await client.query(`SELECT orchestration FROM ${schema}.skills`)).rows[0].orchestration;
    expect(independent.nodes[1].data.tool.prompt_template).toBe(definition.prompt_template);
    expect((await client.query(`SELECT * FROM ${schema}.tools ORDER BY id`)).rows).toEqual(libraryBefore);

    for (const data of [{ toolId: "deleted" }, { toolId: "deleted", tool: null }]) {
      const invalid = { nodes: [{ id: "missing", type: "tool", data }] };
      await client.query(`INSERT INTO ${schema}.skills VALUES ('broken', 'project', $1, NULL)`, [invalid]);
      const beforeFailure = (await client.query(`SELECT * FROM ${schema}.skills ORDER BY id`)).rows;
      await client.query("SAVEPOINT conversion_failure");
      await expect(client.query(migration)).rejects.toThrow(/cannot be resolved/);
      await client.query("ROLLBACK TO SAVEPOINT conversion_failure");
      expect((await client.query(`SELECT * FROM ${schema}.skills ORDER BY id`)).rows).toEqual(beforeFailure);
      await client.query(`DELETE FROM ${schema}.skills WHERE id = 'broken'`);
    }
  } finally {
    await client.query("ROLLBACK");
    await client.end();
  }
});
