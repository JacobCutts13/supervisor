import type postgres from "postgres";

// Resolve once per operation so a warm deployment can span schema preparation.
export async function documentChunks(sql: postgres.Sql) {
  const [row] = await sql<{ prepared: boolean }[]>
    `select to_regclass('document_chunk_by_user') is not null as prepared`;
  return row.prepared
    ? { table: "document_chunk_by_user", column: "user_id" }
    : { table: "document_chunk", column: "learner_id" };
}
