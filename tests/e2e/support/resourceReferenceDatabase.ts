import { Client } from "pg";

export async function connectResourceReferenceDatabase(): Promise<Client> {
  const connectionString = process.env.DATABASE_URL || process.env.DB_URL;
  if (!connectionString || !["localhost", "127.0.0.1", "::1", "[::1]"].includes(new URL(connectionString).hostname)) {
    throw new Error("Resource reference fixtures require a local PostgreSQL connection.");
  }
  const client = new Client({ connectionString });
  await client.connect();
  await client.query("SET statement_timeout = '15s'");
  await client.query("SET idle_in_transaction_session_timeout = '30s'");
  return client;
}

// Model data saved before reference enforcement existed. The bypass is local,
// transaction-scoped, and only used by tests of rejecting or repairing invalid references.
export async function seedInvalidResourceReferences(
  projectId: string,
  resource: { kind: "agent"; id: string; skills: string[] } | { kind: "skill"; id: string; orchestration: unknown },
) {
  const client = await connectResourceReferenceDatabase();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL session_replication_role = replica");
    const result = resource.kind === "agent"
      ? await client.query("UPDATE public.agents SET skills = $1 WHERE project_id = $2 AND id = $3", [resource.skills, projectId, resource.id])
      : await client.query("UPDATE public.skills SET orchestration = $1 WHERE project_id = $2 AND id = $3", [JSON.stringify(resource.orchestration), projectId, resource.id]);
    if (result.rowCount !== 1) throw new Error("Invalid resource fixture was not found in its project.");
    await client.query("COMMIT");
  } finally {
    await client.query("ROLLBACK");
    await client.end();
  }
}
