import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";
import postgres from "postgres";
import { eraseSearchData } from "./delete-account.mjs";

test(
  "passage messages survive retries and concurrent reads within their authenticated account",
  {
    skip: !process.env.SUPERVISOR_SEARCH_TEST_URL,
  },
  async (t) => {
    process.env.DATABASE_URL = process.env.SUPERVISOR_SEARCH_TEST_URL;
    const dir = await mkdtemp(join(process.cwd(), ".pilot-test-"));
    t.after(() => rm(dir, { recursive: true, force: true }));
    await build({
      entryPoints: ["pilot/notes.ts"],
      outdir: dir,
      bundle: true,
      packages: "external",
      platform: "node",
      format: "esm",
    });
    const { writeNote, loadNotes, readNote, validatePassage } = await import(
      pathToFileURL(join(dir, "notes.js"))
    );
    const a = randomUUID(),
      b = randomUUID(),
      id = randomUUID(),
      moduleId = randomUUID();
    const anchor = {
      moduleId,
      field: "text",
      start: 6,
      end: 11,
      quote: "again",
    };
    const library = {
      batches: [
        {
          modules: [
            { id: moduleId, type: "text", content: { rawText: "again again" } },
          ],
        },
      ],
      attempts: [],
    };
    validatePassage(anchor, library);
    assert.throws(() => validatePassage({ ...anchor, start: 1 }, library));
    assert.throws(() => validatePassage(anchor, undefined));
    const sql = postgres(process.env.DATABASE_URL);
    t.after(async () => {
      await sql`delete from notes where user_id in (${a},${b})`;
      await sql.end();
    });
    const read = async () => (await loadNotes(a, [moduleId]))[0];
    const add = (author, entry, passage) =>
      writeNote(a, id, author, passage, entry);
    await writeNote(a, id, "user", anchor);
    assert.deepEqual((await read()).messages, []);
    assert.equal((await read()).unread, false);
    assert.deepEqual(await readNote(a,id), await read());
    await assert.rejects(readNote(b,id), /Note unavailable/);
    const first = { id: randomUUID(), body: "Initial comment" };
    await Promise.all([add("user", first, anchor), add("user", first, anchor)]);
    assert.equal((await read()).messages.length, 1);
    const edit = { ...first, previousBody: first.body, body: "Edited comment" };
    await add("user", edit);
    await add("user", edit);
    await assert.rejects(add("user", { ...edit, body: "Stale edit" }));
    const older = { id: randomUUID(), body: "Earlier reply" };
    await add("agent", older);
    const newer = { id: randomUUID(), body: "Later reply" };
    await add("agent", newer);
    await writeNote(a, id, "user", undefined, undefined, newer.id);
    assert.equal((await read()).unread, true);
    assert.equal((await read()).messages.find(m => m.id === older.id).seen, false);
    await Promise.all([
      add("agent", newer),
      writeNote(a, id, "user", undefined, undefined, older.id),
    ]);
    assert.equal((await read()).unread, false);
    await assert.rejects(
      add("user", {
        ...newer,
        previousBody: newer.body,
        body: "Overwrite reply",
      }),
    );
    await writeNote(a, id, "user", undefined, undefined, newer.id);
    assert.equal((await read()).unread, false);
    assert.deepEqual(
      (await read()).messages.map((m) => m.body),
      [edit.body, older.body, newer.body],
    );
    assert.deepEqual(Array.from(await loadNotes(b, [moduleId])), []);
    await assert.rejects(writeNote(b, id, "agent", undefined, newer));
    await writeNote(b, id, "user", anchor, first);
    await eraseSearchData(sql, a);
    assert.deepEqual(Array.from(await loadNotes(a, [moduleId])), []);
    assert.equal((await loadNotes(b, [moduleId]))[0].messages.length, 1);
  },
);
