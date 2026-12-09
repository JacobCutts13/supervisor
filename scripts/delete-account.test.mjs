import test from "node:test";
import assert from "node:assert/strict";
import { eraseStudyData } from "./delete-account.mjs";

test("retry clears only the blocked learner's originals, staging, session and index", async () => {
  const a = "a".repeat(64), b = "b".repeat(64);
  const paths = id => [`sessions/${id}.json`, `sources/${id}/id.json`,
    `sources/${id}/id/hash.pdf`, `staging/${id}/pending.pdf`];
  const blobs = new Set([...paths(a), ...paths(b)]);
  const search = new Set([a, b]);
  const storage = {
    blocked: async id => id === a,
    list: async ({ prefix }) => ({ blobs: [...blobs].filter(p => p.startsWith(prefix))
      .slice(0, 1).map(pathname => ({ pathname })) }),
    del: async paths => paths.forEach(path => blobs.delete(path)),
  };
  const eraseSearch = async id => search.delete(id);
  await assert.rejects(eraseStudyData(b, storage, eraseSearch), /Block/);
  await assert.rejects(eraseStudyData(a, storage, async () => { throw Error("offline"); }), /offline/);
  assert.deepEqual(search, new Set([a,b]));
  assert.deepEqual(blobs, new Set([...paths(a), ...paths(b)]));
  await eraseStudyData(a, storage, eraseSearch);
  await eraseStudyData(a, storage, eraseSearch);
  assert.deepEqual(blobs, new Set(paths(b)));
  assert.deepEqual(search, new Set([b]));
});

test("PostgreSQL erasure preserves the second learner's indexed passages", {
  skip: !process.env.SUPERVISOR_SEARCH_TEST_URL,
}, async t => {
  const { default: postgres } = await import("postgres");
  const { eraseSearchData } = await import("./delete-account.mjs");
  const sql = postgres(process.env.SUPERVISOR_SEARCH_TEST_URL, { max: 1 });
  t.after(() => sql.end());
  await sql`set search_path to pg_temp`;
  await sql`create temporary table feedback (user_id text)`;
  await sql`create temporary table session_events (user_id text)`;
  await sql`create temporary table notes (user_id text)`;
  await sql`create temporary table document_chunk (learner_id text primary key, passage text)`;
  await sql`insert into document_chunk values ('a','one'),('b','two')`;
  await eraseSearchData(sql, "a");
  await sql`create temporary view document_chunk_by_user as
    select learner_id as user_id, passage from document_chunk`;
  await sql`insert into document_chunk_by_user values ('a','three'),('b','duplicate') on conflict do nothing`;
  await sql`insert into document_chunk values ('a','duplicate') on conflict do nothing`;
  assert.deepEqual(Array.from(await sql`select * from document_chunk_by_user order by user_id`),
    [{user_id:"a", passage:"three"}, {user_id:"b", passage:"two"}]);
  await eraseSearchData(sql, "a");
  await eraseSearchData(sql, "a");
  assert.deepEqual(Array.from(await sql`select * from document_chunk`), [{learner_id:"b", passage:"two"}]);
});
