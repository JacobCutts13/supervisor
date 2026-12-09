import { documentChunks } from "../pilot/document-chunks.ts";
import { deriveUserId } from "../pilot/user-id.ts";
import { pathToFileURL } from "node:url";
import { del, list, put } from "@vercel/blob";
import postgres from "postgres";
import { accountDeleted, deletionMarker } from "../pilot/account.ts";

export async function eraseStudyData(userId, storage, eraseSearch) {
  deletionMarker(userId); // Validate before constructing storage paths.
  if (!await storage.blocked(userId)) throw Error("Block the account first.");
  await eraseSearch(userId);
  for (const prefix of [`sources/${userId}/`, `staging/${userId}/`, `sessions/${userId}.json`]) {
    for (;;) {
      const page = await storage.list({ prefix, limit: 100 });
      const paths = page.blobs.map(blob => blob.pathname).filter(path =>
        prefix.endsWith("/") ? path.startsWith(prefix) : path === prefix);
      if (!paths.length) break;
      await storage.del(paths);
    }
  }
}

export async function eraseSearchData(sql, userId) {
  const { table, column } = await documentChunks(sql);
  await sql.begin(async tx => {
    await tx`delete from feedback where user_id = ${userId}`;
    await tx`delete from session_events where user_id = ${userId}`;
    await tx`delete from notes where user_id = ${userId}`;
    await tx`delete from ${tx(table)} where ${tx(column)} = ${userId}`;
  });
  const rows = await sql`select 1 from ${sql(table)} where ${sql(column)} = ${userId} limit 1`;
  if (rows.length) throw Error("Search data remains.");
}

async function main() {
  const [action, kind, subject] = process.argv.slice(2);
  if (!subject || !["block", "erase"].includes(action) ||
      !(kind === "oauth" && process.env.OAUTH_ISSUER || kind === "pilot" && /^[a-f0-9]{32}$/.test(subject)))
    throw Error("Expected block|erase oauth|pilot verified-subject (OAuth needs OAUTH_ISSUER).");
  const userId = deriveUserId(subject, kind === "oauth" ? process.env.OAUTH_ISSUER : undefined);
  if (action === "block") {
    await put(deletionMarker(userId), "1", { access: "private", addRandomSuffix: false, allowOverwrite: true });
    if (!await accountDeleted(userId)) throw Error("Block not yet visible. Retry.");
    return;
  }
  if (!process.env.DATABASE_URL) throw Error("Set DATABASE_URL for the learner search index.");
  const sql = postgres(process.env.DATABASE_URL, { max: 1 });
  try {
    await eraseStudyData(userId, { list, del, blocked: accountDeleted }, targetUserId => eraseSearchData(sql, targetUserId));
  } finally {
    await sql.end();
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
