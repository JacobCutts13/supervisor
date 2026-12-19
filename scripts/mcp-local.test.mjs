import { eraseStudyData, eraseSearchData } from "./delete-account.mjs";
import { circle, steps } from "./fixtures/visualizer.mjs";
import { BlobPreconditionFailedError } from "@vercel/blob";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { buildWidget } from "./build-widget.mjs";
import { build } from "esbuild";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";

async function learner(t, access, html = "", sessionStore) {
  const dir = await mkdtemp(join(process.cwd(), ".pilot-test-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await build({
    entryPoints: {server:"src/server.ts", state:"src/state.ts", modules:"src/modules.ts", relay:"desktop/server.ts"},
    bundle: true,
    packages: "external",
    platform: "node",
    format: "esm",
    outdir: dir,
  });
  const { createServer } = await import(pathToFileURL(join(dir, "server.js")));
  const { initial } = await import(pathToFileURL(join(dir, "state.js")));
  const { result } = await import(pathToFileURL(join(dir, "modules.js")));
  let session = initial();
  let revision = 0;
  const store = sessionStore ?? {
    load: async () => ({ session, etag: revision ? String(revision) : undefined }),
    save: async (next, etag) => {
      if (etag !== (revision ? String(revision) : undefined)) throw new BlobPreconditionFailedError();
      session = structuredClone(next);
      revision++;
    },
  };
  async function connect(desktop = false) {
    const server = createServer(store, html, access);
    const client = new Client({ name: "pilot-test", version: "1" });
    const [local, remote] = InMemoryTransport.createLinkedPair();
    await server.connect(remote);
    await client.connect(local);
    t.after(() => client.close());
    if (desktop) {
      const { createRelay } = await import(pathToFileURL(join(dir, "relay.js")));
      const relay = createRelay(client);
      const forwarded = new Client({name:"desktop-test",version:"1"});
      const [near, far] = InMemoryTransport.createLinkedPair();
      await relay.connect(far);
      await forwarded.connect(near);
      t.after(() => forwarded.close());
      return { client: forwarded };
    }
    const call = async (name, args = {}) => {
      const result = await client.callTool({ name, arguments: args });
      assert.ok(!result.isError, JSON.stringify(result.content));
      return result.structuredContent;
    };
    // Direct storage inspection / host-event fixtures, never a callable browse tool.
    client.snapshot = async ({ moduleId } = {}) => {
      const { session } = await store.load();
      const modules = moduleId ? session.modules?.batches.flatMap(b => b.modules).filter(m => m.id === moduleId) ?? [] : session.modules?.batches.at(-1)?.modules ?? [];
      return result(modules, session, access);
    };
    call.snapshot = async (args) => (await client.snapshot(args)).structuredContent;
    call.client = client;
    call.listTools = async () => (await client.listTools()).tools.map(tool => tool.name);
    return call;
  }

  return { connect, store, saved: () => session };
}

test("a host caching module widgets by URI loads the new renderer after a deployment", async t => {
  const cache = new Map();
  for (const html of ["old widget", "new widget", "new widget"]) {
    const { connect } = await learner(t, undefined, html);
    const { client } = await connect();
    const { tools } = await client.listTools();
    const uri = tools.find(tool => tool.name === "create_modules")._meta.ui.resourceUri;
    if (!cache.has(uri)) cache.set(uri, (await client.readResource({ uri })).contents[0].text);
    assert.equal(cache.get(uri), html);
  }
  assert.equal(cache.size, 2);
});

test("pre-existing chapter answers retain replay, stale rejection and completion across module writes", async t => {
  const { connect, store, saved } = await learner(t, { validateRefs: async () => {}, evidenceUrl: () => "https://example.test/source" });
  const q = { skill: "Recall", stem: "Choose A", options: ["A", "B"], correct: 0, why: "A is supported", quote: "A" };
  const deck = [{ first: q, retry: { ...q, stem: "Try A again" } }];
  await store.save({ title: "Existing chapter", deck, answers: [] });
  const { createHash } = await import("node:crypto");
  const sessionId = createHash("sha256").update(JSON.stringify(["Existing chapter", deck])).digest("hex");
  const call = await connect();
  const wrong = { sessionId, step: 0, choice: 1 };
  const retry = await call("answer_question", wrong);
  assert.equal(retry.stem, deck[0].retry.stem);
  assert.deepEqual(await call("answer_question", wrong), retry);
  assert.deepEqual(saved().answers, [1]);
  const fresh = await connect();
  await assert.rejects(fresh("answer_question", { ...wrong, choice: 0 }), /Answer no longer applies/);
  await call("create_modules", { modules: [{ type: "text", content: { rawText: "A" }, knowledgeSourceRefs: [{ knowledgeSourceId: randomUUID() }] }] });
  assert.deepEqual(saved().deck, deck);
  assert.deepEqual(saved().answers, [1]);
  const done = await fresh("answer_question", { sessionId, step: 1, choice: 0 });
  assert.equal(done.complete, true);
  assert.deepEqual(await (await connect())("answer_question", { sessionId, step: 1, choice: 0 }), done);
  assert.deepEqual(saved().answers, [1, 0]);
  assert.equal((await fresh.snapshot()).modules.length, 1);
});

test("a learner can create a follow-up and their agent can discover the previous mistake", async t => {
  const sourceId = randomUUID();
  const quote = "A leap year has 366 days.";
  const refs = [{ knowledgeSourceId: sourceId, anchor: { type: "pdf", page: 3 }, snippet: quote }];
  const { connect } = await learner(t, {
    validateRefs: async references => {
      for (const ref of references) {
        if (ref.knowledgeSourceId !== sourceId || ref.anchor.page !== 3 || ref.snippet !== quote) {
          throw Error("Source reference unavailable.");
        }
      }
    },
    evidenceUrl: () => "https://example.test/calendar#page=3",
  });
  const call = await connect();
  const summary = { type: "text", content: { rawText: quote }, knowledgeSourceRefs: refs };
  const question = { type: "multipleChoice", knowledgeSourceRefs: refs,
    content: { prompt: "How long is a leap year?", choices: ["365 days", "366 days"], correctIndices: [1], rationale: quote } };
  await assert.rejects(call("create_modules", { modules: [summary, {
    ...question, knowledgeSourceRefs: [{ ...refs[0], snippet: "An unsupported claim" }],
  }] }));
  assert.deepEqual((await call.snapshot()).modules, [], "an invalid batch must not publish its summary");

  const args = { modules: [summary, question] };
  const { modules } = await call("create_modules", args);
  assert.deepEqual(modules.map(m => m.type), ["text", "multipleChoice"]);
  const questionId = modules[1].id;
  assert.deepEqual((await call("create_modules", args)).modules.map(m => m.id), modules.map(m => m.id));
  assert.ok(!("correctIndices" in modules[1].content));
  const wrong = { moduleId: questionId, choiceIndices: [0], attemptId: randomUUID() };
  await assert.rejects(call("answer_question", { ...wrong, moduleId: modules[0].id }));
  await call("answer_question", wrong);
  const replay = await call("answer_question", wrong);
  assert.equal(replay.modules[0].attempts.length, 1);
  await assert.rejects(call("answer_question", { ...wrong, choiceIndices: [1] }));
  await assert.rejects(call("answer_question", { ...wrong, attemptId: randomUUID() }));

  const followup = { ...question, content: { ...question.content, prompt: "Which year includes one extra day?" } };
  const next = await call("create_modules", { modules: [followup] });
  const fresh = await connect();
  const resume = await fresh.snapshot();
  assert.equal(resume.modules[0].id, next.modules[0].id);
  assert.equal(resume.modules[0].attempts.length, 0);
  const retry = await fresh("answer_question", { moduleId: questionId, choiceIndices: [1],
    attemptId: randomUUID(), previousAttemptId: wrong.attemptId });
  assert.deepEqual(retry.modules[0].attempts.map(attempt => attempt.correct), [false, true]);
});

test("search saved passages and modules across retries and learners", { skip: !process.env.SUPERVISOR_SEARCH_TEST_URL }, async t => {
  const previousUrl = process.env.DATABASE_URL;
  delete process.env.DATABASE_URL;
  t.after(() => {
    if (previousUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = previousUrl;
  });
  const dir = await mkdtemp(join(process.cwd(), ".pilot-test-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await build({ entryPoints: ["src/sources.ts"], bundle: true, packages: "external", platform: "node", format: "esm", outdir: dir });
  const { createSourceAccess } = await import(pathToFileURL(join(dir, "sources.js")));
  const { chromium } = await import("playwright-core");
  const browser = await chromium.launch({ timeout: 15000 });
  t.after(() => browser.close());
  const fact = "Cannulas appear in the equipment inventory.";
  const page = await browser.newPage();
  await page.setContent('<p style="break-after:page">Storage rooms</p><p>' + fact + '</p>');
  const bytes = await page.pdf();
  const userId = randomUUID().replaceAll("-", "").repeat(2), id = randomUUID(), later = randomUUID();
  const files = new Map([[id, { file: { title: "Week Four" }, bytes }]]);
  const ids = [id, later];
  const storage = {
    listIds: async who => who === userId ? ids : [],
    getFile: async (who, key) => who === userId ? files.get(key) : null,
  };
  const access = who => createSourceAccess(who, "local", "https://example.test", storage);
  const sessionPath = `sessions/${userId}.json`;
  const blobs = new Map();
  const client = await learner(t, access(userId), "", {
    load: async () => ({ session: JSON.parse(blobs.get(sessionPath) ?? "{}") }),
    save: async session => { blobs.set(sessionPath, JSON.stringify(session)); },
  });
  const unconfigured = await client.connect();
  assert.ok(!(await unconfigured.listTools()).includes("search_knowledge"));
  process.env.DATABASE_URL = process.env.SUPERVISOR_SEARCH_TEST_URL;
  const call = await client.connect();
  const search = query => call("search_knowledge", {query});
  const ref = { knowledgeSourceId: id, anchor: { type: "pdf", page: 2 }, snippet: fact };
  const drafts = [
    ["Cannulas are stocked.", ref],
    ["Review inventory.", ref],
    ["Equipment layout.", {knowledgeSourceId: id, anchor: {type: "pdf", page: 1}}],
  ].map(([text, reference]) => ({type: "text", content: {rawText: text}, knowledgeSourceRefs: [reference]}));
  const created = (await call("create_modules", {modules: drafts})).modules;

  // Synthetic title-first baseline: inspect pages only for matching titles.
  async function baseline(query) {
    const passages = [];
    for (const [key, source] of files) {
      if (!source.file.title.toLowerCase().includes(query.toLowerCase())) continue;
      passages.push(...(await call("read_knowledge_source", {knowledgeSourceId: key})).pages);
    }
    return passages;
  }
  assert.equal((await baseline("cannulas")).length, 0);
  assert.equal((await baseline("Week Four")).length, 2);
  const results = await search("cannulas");
  assert.deepEqual(results.unavailableSourceIds, [later]);
  assert.deepEqual(results.sources.map(s => [s.knowledgeSourceId, s.title]), [[id, "Week Four"]]);
  const [passage] = results.sources[0].passages;
  assert.deepEqual(passage.anchor, ref.anchor);
  assert.equal(passage.snippet, fact);
  assert.equal(new URL(passage.url).hash, "#page=2");
  assert.deepEqual(results.modules.map(m => m.id), created.slice(0, 2).map(m => m.id));
  assert.deepEqual(results.modules[0].knowledgeSourceRefs, [ref]);
  assert.equal((await search("Week Four")).sources.length, 1);
  assert.deepEqual((await search("layout")).modules.map(m => m.id), [created[2].id]);
  files.set(later, {file: {title: "Week Five"}, bytes});
  for (let i = 0; i < 2; i++) {
    const retry = await search("cannulas");
    assert.deepEqual(retry.unavailableSourceIds, []);
    assert.deepEqual(retry.sources.map(s => s.knowledgeSourceId).sort(), [id, later].sort());
    assert.deepEqual(retry.modules, results.modules);
  }
  const { default: postgres } = await import("postgres");
  const db = postgres(process.env.SUPERVISOR_SEARCH_TEST_URL);
  t.after(async () => {
    await db`delete from document_chunk_by_user where user_id = ${userId}`;
    await db.end();
  });
  await db`delete from document_chunk_by_user where user_id = ${userId}`;
  const rebuilt = await search("cannulas");
  assert.deepEqual(rebuilt.modules, results.modules);
  assert.deepEqual(rebuilt.sources.find(s => s.knowledgeSourceId === id).passages[0].anchor, ref.anchor);
  assert.deepEqual((await call.snapshot({moduleId: created[0].id})).modules[0].knowledgeSourceRefs, [ref]);
  const visual = { type: "visualizer", content: { title: "Concentric", description: "Radius changes", html: steps }, knowledgeSourceRefs: [ref] };
  const [stored] = (await call("create_modules", { modules: [visual] })).modules;
  const noteId = randomUUID();
  await call("save_note", { widgetKey: access(userId).noteWidgetKey, noteId,
    passage: { moduleId: stored.id, field: "text", start: 0, end: 6, quote: "Radius" },
    message: { id: randomUUID(), body: "Compare the steps." } });
  t.after(async () => {
    const cleanup = postgres(process.env.SUPERVISOR_SEARCH_TEST_URL);
    try { await cleanup`delete from notes where user_id = ${userId}`; } finally { await cleanup.end(); }
  });
  const fresh = await client.connect();
  assert.equal((await fresh("search_knowledge", { query: "compare" })).notes[0].id, noteId);
  const [found] = (await fresh("search_knowledge", { query: "concentric" })).modules;
  assert.deepEqual(found.content, { title: "Concentric", description: "Radius changes" });
  assert.deepEqual((await fresh("search_knowledge", { query: found.id })).modules, [{ ...visual, id: stored.id }]);
  assert.equal((await fresh("read_knowledge_source", { knowledgeSourceId: found.knowledgeSourceRefs[0].knowledgeSourceId })).pages[1].text.trim(), fact);
  const empty = {notes: [], sources: [], modules: [], unavailableSourceIds: []};
  assert.deepEqual(await search("astronomy"), empty);
  // Eleven identical PDFs exceed both display limits. Physical page five
  // starts with a quote split between the first two chunks.
  const quote = "before cannulas";
  await page.setContent('<style>p {break-after:page}</style>' +
    '<p>Cannulas</p>'.repeat(4) + '<div>' + 'pad '.repeat(198) +
    quote + ' filler'.repeat(180) + ' unrelated ending</div>');
  const longPdf = await page.pdf();
  const many = Array.from({length: 11}, () => randomUUID()).sort();
  for (const key of many) files.set(key, {file: {title: "Practice"}, bytes: longPdf});
  ids.splice(0, ids.length, ...many);
  const seeded = [
    [many[0], 5, "before  \n cannulas"],
    [many.at(-1), 1],
    [many[0], 5, "unrelated ending"],
  ].map(([key, number, snippet], i) => ({
    type: "text", content: {rawText: "Practice item " + i},
    knowledgeSourceRefs: [{knowledgeSourceId: key, anchor: {type: "pdf", page: number}, ...(snippet && {snippet})}],
  }));
  const saved = (await call("create_modules", {modules: seeded})).modules;
  const started = performance.now();
  const cold = await search("cannulas");
  const warmed = performance.now();
  const warm = await search("cannulas");
  t.diagnostic(`11 five-page local PDFs: cold ${Math.round(warmed - started)} ms, warm ${Math.round(performance.now() - warmed)} ms`);
  assert.deepEqual(cold.modules, warm.modules);
  assert.equal(cold.sources.flatMap(s => s.passages).length, 30);
  assert.ok(!cold.sources.some(s => s.knowledgeSourceId === many[0] && s.passages.some(p => p.anchor.page === 5)));
  assert.ok(!cold.sources.some(s => s.knowledgeSourceId === many.at(-1)));
  assert.deepEqual(cold.modules.filter(m => saved.some(item => item.id === m.id)).map(m => m.id), saved.slice(0, 2).map(m => m.id));
  const listIds = storage.listIds;
  storage.listIds = async () => { throw Error("Blob listing unavailable"); };
  const partial = await search("cannulas");
  assert.equal(partial.sourceListingUnavailable, true);
  assert.deepEqual(partial.sources.map(s => s.knowledgeSourceId), warm.sources.map(s => s.knowledgeSourceId));
  assert.deepEqual(partial.modules, warm.modules);
  storage.listIds = listIds;
  const other = await (await learner(t, access(randomUUID()))).connect();
  assert.deepEqual(await other("search_knowledge", {query: "cannulas"}), empty);
  assert.deepEqual(await other("search_knowledge", {query: stored.id}), empty);
  await eraseStudyData(userId, {
    blocked: async () => true,
    list: async ({prefix}) => ({blobs: [...blobs.keys()].filter(path => path.startsWith(prefix)).map(pathname => ({pathname}))}),
    del: async paths => paths.forEach(path => blobs.delete(path)),
  }, id => eraseSearchData(db, id));
  assert.equal(blobs.has(sessionPath), false);
  ids.length = 0;
  const afterErasure = await client.connect();
  assert.deepEqual(await afterErasure("search_knowledge", {query: stored.id}), empty);
});

test("Continue reveals one module, survives lost replies and host result delivery, and requests a batch once", { timeout: 60000 }, async t => {
  const { chromium } = await import("playwright-core");
  const { mountActivity } = await import("./module-host.mjs");
  const html = await buildWidget();
  const { connect } = await learner(t, { noteWidgetKey: "a".repeat(64), validateRefs: async () => {}, readPages: async () => ({ title: "Source", pages: [{ page: 3, text: "Stored source passage" }] }), evidenceUrl: () => "https://example.test/file" }, html);
  const call = await connect();
  const { client } = call;
  const refs = [{ knowledgeSourceId: randomUUID(), anchor: { type: "pdf", page: 3 } }];
  const summary = { type: "text", content: { rawText: "# Learn\n\nRead **this chapter** and *reflect*.\n\n- First\n- Second\n\n<script>alert(1)</script>\n\n[Unsafe](javascript:alert%281%29) [Safe](https://example.test)" }, knowledgeSourceRefs: refs };
  const question = prompt => ({ type: "multipleChoice", content: { prompt, choices: ["A", "B"], correctIndices: [0], rationale: "Saved feedback." }, knowledgeSourceRefs: refs });
  const created = await client.callTool({ name: "create_modules", arguments: { modules: [summary, question("First?"), question("Second?")] } });
  const ids = created.structuredContent.modules.map(m => m.id);
  const resource = await client.readResource({ uri: "ui://supervisor/modules.html" });
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const messages = [];
  const firstQuestionContinued = Promise.withResolvers();
  let loseContinue = true, loseAnswer = true;
  const forward = async request => {
    const result = await client.callTool(request);
    if (request.arguments.continue && request.arguments.moduleId === ids[1] && !result.isError) firstQuestionContinued.resolve();
    if (request.arguments.continue && loseContinue) { loseContinue = false; throw Error("Lost saved response"); }
    if (request.arguments.choiceIndices && loseAnswer) { loseAnswer = false; throw Error("Lost saved answer"); }
    return result;
  };
  async function open(result, onMessage = message => { messages.push(message); return {}; }) {
    const page = await browser.newPage({ viewport: { width: 360, height: 800 }, hasTouch: true, reducedMotion: "reduce" });
    const frame = await mountActivity(page, resource.contents[0].text, {}, result, forward, onMessage, { theme: "dark" });
    return { page, frame };
  }
  const { page, frame } = await open(created);
  await frame.getByRole("heading", { name: "Learn" }).waitFor();
  assert.equal(await frame.locator("section").count(), 1);
  assert.equal(await frame.locator(".markdown strong").textContent(), "this chapter");
  assert.equal(await frame.locator("em").textContent(), "reflect");
  assert.equal(await frame.locator("li").count(), 2);
  assert.equal(await frame.locator(".markdown script").count(), 0);
  assert.equal(await frame.getByText("Unsafe", { exact: true }).getAttribute("href"), null);
  assert.equal(await frame.getByRole("link", { name: "Safe" }).getAttribute("href"), "https://example.test/");
  await frame.getByRole("button", { name: "Continue →", exact: true }).dblclick();
  await frame.getByText(/Could not confirm progress/).waitFor();
  assert.equal(await frame.locator("section").count(), 2);
  await frame.getByRole("button", { name: "Retry saving progress", exact: true }).press("Enter");
  await frame.getByRole("heading", { name: "First?", exact: true }).waitFor();
  assert.equal(await frame.locator("section").count(), 2);

  assert.equal(await frame.getByRole("button", { name: "Continue →", exact: true }).count(), 0);
  await frame.getByRole("button", { name: "B", exact: true }).click();
  await frame.getByText("Could not confirm the saved answer.").waitFor();
  await frame.getByRole("button", { name: "Retry saving answer", exact: true }).click();
  await frame.getByText("Answer: A. Saved feedback.").waitFor();
  assert.equal((await call.snapshot({ moduleId: ids[1] })).modules[0].attempts.length, 1);
  assert.equal(messages.length, 0);
  await frame.getByRole("button", { name: "Continue →", exact: true }).click();
  await firstQuestionContinued.promise;
  const fresh = await connect();
  const reopened = await open(await fresh.client.snapshot({}));
  await reopened.frame.getByText("Answer: A. Saved feedback.").waitFor();
  assert.equal(await reopened.frame.getByRole("button", { name: "Try again", exact: true }).count(), 0);
  await reopened.frame.getByRole("heading", { name: "Second?", exact: true }).waitFor();
  assert.equal(await reopened.frame.locator("section").count(), 3);
  await reopened.page.setViewportSize({ width: 640, height: 800 });
  assert.ok(await reopened.frame.locator("main").evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await reopened.page.setViewportSize({ width: 360, height: 800 });
  await reopened.frame.getByRole("button", { name: "Source 1", exact: true }).first().click();
  await reopened.frame.getByRole("dialog").getByRole("button", { name: "Open original" }).click();
  await reopened.frame.getByRole("dialog").getByRole("button", { name: "Close", exact: true }).click();
  assert.equal(await reopened.page.evaluate(() => window.openedSource), "https://example.test/file");
  const second = reopened.frame.locator("section").last();
  await second.getByRole("button", { name: "A", exact: true }).click();
  await second.getByText("Correct. Saved feedback.").waitFor();
  await second.getByRole("button", { name: "Continue →", exact: true }).click();
  await reopened.frame.getByText(/If it appears in the composer, press Send/).waitFor();
  assert.equal(messages.length, 1);
  for (const id of ids) assert.ok(messages[0].content[0].text.includes(id));
  const completed = await open(await fresh.client.snapshot({}));
  await completed.frame.getByText("These modules are complete. Continue in chat when you are ready.").waitFor();
  assert.equal(messages.length, 1);
  const first = completed.frame.locator("section").nth(1);
  assert.equal(await first.getByRole("button", { name: "Try again", exact: true }).count(), 0);
  assert.equal((await fresh.snapshot({ moduleId: ids[1] })).modules[0].attempts.length, 1);
  assert.equal(messages.length, 1);
  assert.ok(await frame.locator("main").evaluate(el => document.documentElement.scrollWidth <= innerWidth));
  await page.close();
});

test("choice actions wrap and retain the saved grade across host theme changes", { timeout: 60000 }, async t => {
  const { chromium } = await import("playwright-core");
  const { mountActivity } = await import("./module-host.mjs");
  const { connect } = await learner(t, { validateRefs: async () => {}, readPages: async () => ({ title: "Source", pages: [{ page: 3, text: "Stored source passage" }] }), evidenceUrl: () => "https://example.test/file" }, await buildWidget());
  const { client } = await connect();
  const browser = await chromium.launch({ timeout: 15000 });
  t.after(() => browser.close());
  for (const width of [360, 640]) {
    const page = await browser.newPage({ colorScheme: width === 360 ? "light" : "dark" });
    const initialTheme = width === 360 ? "dark" : "light";
    const otherTheme = initialTheme === "dark" ? "light" : "dark";
    const choices = ["Store a second copy on a separate device. ".repeat(6).trim(), "Leave the only copy on the laptop."];
    const created = await client.callTool({ name: "create_modules", arguments: { modules: [{
      type: "multipleChoice", content: { prompt: "Which backup survives a laptop failure? " + width, choices, correctIndices: [0], rationale: "The separate device retains a copy." },
      knowledgeSourceRefs: [{ knowledgeSourceId: randomUUID() }],
    }] } });
    const frame = await mountActivity(page, (await client.readResource({ uri: "ui://supervisor/modules.html" })).contents[0].text,
      {}, await client.snapshot({}), request => client.callTool(request), undefined, { theme: initialTheme });
    await page.locator("iframe").evaluate((element, width) => element.style.width = width + "px", width);
    const background = { dark: "rgb(18, 18, 18)", light: "rgb(255, 255, 255)" };
    const row = frame.locator("[role=button]").first();
    const checkTheme = async theme => {
      await frame.locator('html[data-theme="' + theme + '"]').waitFor();
      assert.equal(await frame.locator("main").evaluate(el => getComputedStyle(el.querySelector("section")).backgroundColor), background[theme]);
    };
    await checkTheme(initialTheme);
    const action = frame.locator('fieldset [role=button]').first();
    await action.press("Space");
    await frame.getByText("Correct. The separate device retains a copy.").waitFor();
    await page.evaluate(theme => window.changeTheme(theme), otherTheme);
    await checkTheme(otherTheme);
    assert.ok(await row.evaluate(el => el.ownerDocument.documentElement.scrollWidth <= innerWidth));
    const saved = () => client.snapshot({ moduleId: created.structuredContent.modules[0].id });
    await frame.getByText("Saving answer…", {exact:true}).waitFor({state:'hidden'});
    assert.equal((await saved()).structuredContent.modules[0].attempts.length, 1);
    const fallback = await browser.newPage({ colorScheme: otherTheme });
    const osFrame = await mountActivity(fallback, (await client.readResource({ uri: "ui://supervisor/modules.html" })).contents[0].text,
      {}, await saved(), request => client.callTool(request));
    assert.equal(await osFrame.locator("section").evaluate(el => getComputedStyle(el).backgroundColor), background[otherTheme]);
    await page.screenshot({ path: `/tmp/supervisor-resume-${width}.png` });
    await page.close();
    await fallback.close();
  }
});

test("select the second passage, save a note, then reopen the agent reply in a fresh module", {
  skip: !process.env.SUPERVISOR_SEARCH_TEST_URL,
}, async t => {
  const dbUrl = process.env.DATABASE_URL;
  process.env.DATABASE_URL = process.env.SUPERVISOR_SEARCH_TEST_URL;
  t.after(() => {
    if (dbUrl) process.env.DATABASE_URL = dbUrl;
    else delete process.env.DATABASE_URL;
  });
  const { chromium } = await import("playwright-core");
  const { mountActivity } = await import("./module-host.mjs");
  const {default: postgres} = await import("postgres");
  const userId = randomUUID();
  const db = postgres(process.env.DATABASE_URL);
  t.after(async () => { await db`delete from notes where user_id=${userId}`; await db.end(); });
  const html = await buildWidget();
  const dir = await mkdtemp(join(process.cwd(), ".pilot-test-"));
  t.after(() => rm(dir,{recursive:true,force:true}));
  await build({entryPoints:["src/sources.ts"],bundle:true,packages:"external",platform:"node",format:"esm",outdir:dir});
  const {createSourceAccess} = await import(pathToFileURL(join(dir,"sources.js")));
  const accessFor = id => ({
    ...createSourceAccess(id, "test", "https://example.test", {listIds:async () => []}),
    validateRefs:async () => {},
  });
  const {connect} = await learner(t, accessFor(userId), html);
  const {client} = await connect();
  const created = await client.callTool({name:"create_modules", arguments:{modules:[
    {type:"text",content:{rawText:"Study it. Study it."},knowledgeSourceRefs:[{knowledgeSourceId:randomUUID()}]},
  ]}});
  const moduleId = created.structuredContent.modules[0].id;
  const browser = await chromium.launch({ timeout: 15000 });
  t.after(() => browser.close());
  const resource = await client.readResource({uri:"ui://supervisor/modules.html"});
  async function open(client, result, theme, call = params => client.callTool(params)) {
    const page = await browser.newPage({viewport:{width:360,height:800}});
    const frame = await mountActivity(page, resource.contents[0].text, {}, result, call,
      () => { assert.fail("Saving a note requested a chat turn"); }, {theme});
    return {frame,page};
  }
  let releaseSave;
  const pendingSave = new Promise(resolve => { releaseSave = resolve; });
  const {frame,page} = await open(client,created,"light", async params => {
    if (params.name === "save_note") await pendingSave;
    return client.callTool(params);
  });
  const passage = frame.getByText("Study it. Study it.",{exact:true});
  await passage.waitFor();
  const origin = await page.locator("iframe").evaluate(el => {
    const rect = el.getBoundingClientRect();
    return {x:rect.left+el.clientLeft,y:rect.top+el.clientTop};
  });
  const offsets = await passage.evaluate(el => {
    const range = document.createRange();
    range.setStart(el.firstChild,10);
    range.setEnd(el.firstChild,19);
    const rect = range.getBoundingClientRect();
    return {start:rect.left,end:rect.right,y:rect.top+rect.height/2};
  });
  await page.mouse.move(origin.x+offsets.start+.1,origin.y+offsets.y);
  await page.mouse.down();
  await page.mouse.move(origin.x+offsets.end-.1,origin.y+offsets.y,{steps:12});
  await page.mouse.up();
  const box = frame.getByRole("textbox");
  assert.ok(await box.evaluate(el => document.activeElement === el));
  assert.equal(await box.evaluate(el => {
    const clipboardData = new DataTransfer();
    el.dispatchEvent(new ClipboardEvent("copy",{bubbles:true,cancelable:true,clipboardData}));
    return clipboardData.getData("text/plain");
  }),"Study it.");
  await box.pressSequentially("Explain this example.");
  await box.press("Escape");
  await frame.getByRole("button",{name:/Undo/}).click();
  assert.equal(await box.inputValue(),"Explain this example.");
  await frame.getByRole("button",{name:/Save/}).click();
  assert.equal(await box.isEditable(),false);
  assert.equal(await frame.getByRole("button",{name:/Cancel/}).isDisabled(),true);
  await box.press("Escape");
  assert.equal(await box.inputValue(),"Explain this example.");
  releaseSave();
  await frame.locator("mark").waitFor();
  const next = await connect();
  const snapshot = await next.snapshot({moduleId});
  const [note] = snapshot.notes;
  assert.deepEqual([note.start,note.end,note.quote],[10,19,"Study it."]);
  assert.deepEqual(note.messages.map(m => m.body),["Explain this example."]);
  assert.equal((await next("search_knowledge",{query:"explain"})).notes[0].id,note.id);
  const second = await (await learner(t,accessFor(randomUUID()),html)).connect();
  assert.deepEqual((await second("search_knowledge",{query:"explain"})).notes,[]);
  assert.deepEqual((await second.client.snapshot({moduleId})).structuredContent.modules,[]);
  const tools = (await next.client.listTools()).tools;
  const replyTool = tools.find(tool => tool.title === "Reply to a note");
  assert.equal((await second.client.callTool({name:replyTool.name,arguments:{noteId:note.id,message:{id:randomUUID(),body:"guessed"}}})).isError,true);
  assert.equal(replyTool.name,"reply_to_note");
  const denied = await next.client.callTool({name:"save_note",arguments:{noteId:note.id,widgetKey:"0".repeat(64),message:{id:randomUUID(),body:"forged"}}});
  assert.equal(denied.isError,true);
  const sessionEvents = () => next("poll_session_events",{sessionId:created.structuredContent.sessionId,waitMs:0});
  const firstCursor = (await sessionEvents()).events.find(e => e.payload.noteId === note.id).cursor;
  await next(replyTool.name,{noteId:note.id,eventCursor:firstCursor,message:{id:randomUUID(),body:"Compare both occurrences."}});
  const fresh = await connect();
  const result = await fresh.client.snapshot({moduleId});
  assert.equal(result.structuredContent.notes[0].unread,true);
  const {frame: reopened} = await open(fresh.client,result,"dark");
  const mark = reopened.getByRole("button",{name:"Study it."});
  await mark.focus();
  await reopened.getByRole("tooltip").waitFor();
  assert.equal((await fresh.snapshot({moduleId})).notes[0].unread,true);
  await mark.press("Enter");
  await reopened.locator(".note-history").getByText("Compare both occurrences.",{exact:true}).waitFor();
  await reopened.locator("mark:not(.unread)").waitFor();
  assert.equal((await fresh.snapshot({moduleId})).notes[0].unread,false);
  const text = reopened.locator("section p").first();
  async function selectFirst() {
    await text.focus();
    await text.evaluate(el => {
      const range = document.createRange();
      range.setStart(el.firstChild,0);
      range.setEnd(el.firstChild,9);
      window.getSelection().removeAllRanges();
      window.getSelection().addRange(range);
    });
    await text.press("Enter");
  }
  await selectFirst();
  const add = reopened.getByRole("textbox");
  await add.press("Escape");
  assert.equal((await fresh.snapshot({moduleId})).notes.length,1);
  await selectFirst();
  const save = reopened.getByRole("button",{name:/Save/});
  const chord = await save.getAttribute("aria-keyshortcuts");
  await add.press(chord);
  await reopened.locator("mark").nth(1).waitFor();
  const bare = (await fresh.snapshot({moduleId})).notes.find(n => n.start === 0);
  assert.deepEqual([bare.messages.length,bare.unread],[0,false]);
  await assert.rejects(fresh("save_note",{widgetKey:created._meta.noteWidgetKey,noteId:randomUUID(),
    passage:{moduleId,field:note.field,start:6,end:14,quote:"it. Stud"}}), /already has a note/);
  assert.equal((await fresh.snapshot({moduleId})).notes.length,2);
  assert.ok(await text.evaluate(el => el.ownerDocument.documentElement.scrollWidth <= innerWidth));
});

test("a whole saved article retains Unicode Markdown and late repeated-passage notes on reopen", { skip: !process.env.SUPERVISOR_SEARCH_TEST_URL }, async t => {
  const previous = process.env.DATABASE_URL;
  process.env.DATABASE_URL = process.env.SUPERVISOR_SEARCH_TEST_URL;
  t.after(() => { if (previous) process.env.DATABASE_URL = previous; else delete process.env.DATABASE_URL; });
  const userId = randomUUID();
  const { default: postgres } = await import("postgres");
  const sql = postgres(process.env.DATABASE_URL);
  t.after(async () => { await sql`delete from notes where user_id=${userId}`; await sql.end(); });
  const dir = await mkdtemp(join(process.cwd(), ".pilot-test-"));
  t.after(() => rm(dir, {recursive:true,force:true}));
  await build({entryPoints:["src/sources.ts"],bundle:true,packages:"external",platform:"node",format:"esm",outdir:dir});
  const {createSourceAccess} = await import(pathToFileURL(join(dir,"sources.js")));
  const sourceId = randomUUID();
  const text = "# Café 🦉\n\nStudy **it**.\n\n" + "La lumière traverse le prisme. ".repeat(480) +
    "\n\nStudy **it**.\n\n- First\n- Final prism observation";
  const access = createSourceAccess(userId, "test", "https://example.test", {
    listIds: async () => [sourceId],
    getFile: async (owner, id) => owner === userId && id === sourceId
      ? {file:{title:"Prism",format:"text"},bytes:Buffer.from(text)} : null,
  });
  const { connect } = await learner(t, access, await buildWidget());
  const call = await connect();
  const request = {name:"create_modules", arguments:{modules:[{type:"text",content:{knowledgeSourceId:sourceId}}]}};
  const created = await call.client.callTool(request);
  assert.equal(created._meta.rawText[created.structuredContent.modules[0].id], text);
  assert.ok(!created.content[0].text.includes("Final prism observation"));
  t.diagnostic(`article ${Buffer.byteLength(text)} bytes, MCP result ${Buffer.byteLength(JSON.stringify(created))} bytes`);
  const moduleId = created.structuredContent.modules[0].id;
  const start = text.lastIndexOf("Study"), end = start + "Study **it**.".length;
  const { chromium } = await import("playwright-core");
  const { mountActivity } = await import("./module-host.mjs");
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 360, height: 800 } });
  const articlePage = await browser.newPage();
  const reader = await mountActivity(articlePage, (await call.client.readResource({uri:"ui://supervisor/modules.html"})).contents[0].text, {}, created, params => call.client.callTool(params));
  const article = reader.locator("div.markdown");
  await reader.getByText("Final prism observation", {exact:true}).waitFor();
  await article.focus();
  const repeated = article.locator("p").filter({hasText:"Study it."}).last();
  await repeated.scrollIntoViewIfNeeded();
  await repeated.evaluate(paragraph => {
    const range = document.createRange();
    range.selectNodeContents(paragraph);
    getSelection().removeAllRanges();
    getSelection().addRange(range);
  });
  await article.press("Enter");
  await reader.getByRole("textbox").fill("Second occurrence");
  await reader.getByRole("button", {name:/Save/}).click();
  await reader.locator("mark").first().waitFor();
  const [savedNote] = (await call.snapshot()).notes;
  const noteId = savedNote.id;
  await articlePage.close();
  const fresh = await connect();
  const [hit] = (await fresh("search_knowledge", {query:"occurrence"})).notes;
  assert.deepEqual([hit.id, hit.moduleId, hit.quote], [noteId, moduleId, text.slice(start, end)]);
  const reopened = await fresh.client.callTool(request);
  assert.equal(reopened.structuredContent.modules[0].id, moduleId);
  assert.equal(reopened.structuredContent.notes[0].messages[0].body, "Second occurrence");
  const frame = await mountActivity(page, (await fresh.client.readResource({ uri: "ui://supervisor/modules.html" })).contents[0].text, {}, reopened, params => fresh.client.callTool(params));
  await frame.locator("mark").first().waitFor();
  assert.equal(await frame.locator(".markdown strong").count(), 2);
  assert.equal(await frame.locator(".markdown strong").first().locator("mark").count(), 0);
  assert.equal(await frame.locator(".markdown strong").last().locator("mark").textContent(), "it");
  await frame.locator("mark").first().press("Enter");
  await frame.locator(".note-history").getByText("Second occurrence",{exact:true}).waitFor();
  await frame.getByRole("button", { name: /Cancel/ }).click();
  const passage = frame.locator("div.markdown");
  await passage.focus();
  await passage.evaluate(el => {
    const p = el.querySelector("p");
    const range = document.createRange();
    range.setStart(p.firstChild, 0);
    range.setEnd(p.querySelector("strong").firstChild, 2);
    getSelection().removeAllRanges(); getSelection().addRange(range);
  });
  await passage.press("Enter");
  await frame.getByRole("textbox").fill("Across formatting");
  await frame.getByRole("button", { name: /Save/ }).click();
  await frame.locator(".markdown strong").first().locator("mark").waitFor();
  const notes = (await fresh.snapshot()).notes;
  const legacy = notes.find(n => n.id === noteId);
  assert.deepEqual([legacy.start, legacy.end, legacy.quote], [start, end, text.slice(start, end)]);
  const added = notes.find(n => n.id !== noteId);
  assert.deepEqual([added.start, added.end, added.quote], [text.indexOf("Study"), text.indexOf("it") + 2, "Study **it"]);
  assert.ok(await passage.evaluate(el => document.documentElement.scrollWidth <= innerWidth));
});

test("unsupported, refused and uncertain final requests retain completion without automatic resend", { timeout: 60000 }, async t => {
  const { chromium } = await import("playwright-core");
  const { mountActivity } = await import("./module-host.mjs");
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const { connect } = await learner(t, { noteWidgetKey: "d".repeat(64), validateRefs: async () => {}, evidenceUrl: () => "https://example.test" }, await buildWidget());
  const { client } = await connect();
  const html = (await client.readResource({ uri: "ui://supervisor/modules.html" })).contents[0].text;
  for (const mode of ["unsupported", "refused", "uncertain"]) {
    let messages = 0;
    const receive = mode === "unsupported" ? undefined : () => { messages++; if (mode === "uncertain") throw Error("Lost host response"); return { isError: true }; };
    const created = await client.callTool({ name: "create_modules", arguments: { modules: [{ type: "text", content: { rawText: mode }, knowledgeSourceRefs: [{ knowledgeSourceId: randomUUID() }] }] } });
    const page = await browser.newPage();
    delete created.structuredContent.sessionId; // Host-cached legacy card.
    const frame = await mountActivity(page, html, {}, created, request => client.callTool(request), receive);
    await frame.getByRole("button", { name: "Continue →", exact: true }).click();
    await frame.getByText(/Say “continue” in chat/).waitFor();
    assert.equal(messages, mode === "unsupported" ? 0 : 1);
    const fresh = await connect();
    const reopenedPage = await browser.newPage();
    const reopened = await mountActivity(reopenedPage, html, {}, await fresh.client.snapshot({}), request => fresh.client.callTool(request), receive);
    await reopened.getByText("These modules are complete. Continue in chat when you are ready.").waitFor();
    assert.equal(messages, mode === "unsupported" ? 0 : 1);
    await page.close(); await reopenedPage.close();
  }
});

test("citations show only owned PDF text and preserve multiple same-page references", async t => {
  const { chromium } = await import("playwright-core");
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  const pages = ["First page.", "Exact stored passage. Another exact passage.", "Third.", "Fourth.", "Fifth.", "Final page."];
  await page.setContent(pages.map(text => '<p style="break-after:page">' + text + '</p>').join(""));

  const bytes = await page.pdf();
  const userId = randomUUID(), sourceId = randomUUID();
  let available = true;
  const storage = {
    listIds: async who => who === userId && available ? [sourceId] : [],
    getFile: async (who, id) => who === userId && id === sourceId && available
      ? { file: { title: "Citation source" }, bytes } : null,
  };
  const dir = await mkdtemp(join(process.cwd(), ".pilot-test-"));
  t.after(() => rm(dir, {recursive:true,force:true}));
  await build({entryPoints:["src/sources.ts"],bundle:true,packages:"external",platform:"node",format:"esm",outdir:dir});
  const {createSourceAccess} = await import(pathToFileURL(join(dir,"sources.js")));
  const own = await learner(t, createSourceAccess(userId,"test","https://example.test",storage));
  const {client} = await own.connect();
  const whole = await client.callTool({name:"create_modules",arguments:{modules:[{type:"text",content:{knowledgeSourceId:sourceId}}]}});
  assert.deepEqual(whole._meta.rawText[whole.structuredContent.modules[0].id].split("\n\n").map(page => page.trim()), pages);
  const refs = [
    {knowledgeSourceId:sourceId, anchor:{type:"pdf",page:2},snippet:"Exact stored passage."},
    {knowledgeSourceId:sourceId, anchor:{type:"pdf",page:2},snippet:"Another exact passage."},
  ];
  const result = await client.callTool({name:"create_modules",arguments:{modules:[
    {type:"text",content:{rawText:"An authored paraphrase, not source evidence."},knowledgeSourceRefs:refs},
  ]}});
  assert.ok(!result.isError);
  const moduleId = result.structuredContent.modules[0].id;
  assert.deepEqual(result.structuredContent.modules[0].knowledgeSourceRefs,refs);
  assert.deepEqual(result._meta.evidencePreviews[moduleId],[
    {title:"Citation source",page:2,excerpt:"Exact stored passage. Another exact passage."},
    {title:"Citation source",page:2,excerpt:"Another exact passage."},
  ]);
  assert.ok(result._meta.evidenceUrls[moduleId].every(url => new URL(url).hash === "#page=2"));
  assert.ok(!JSON.stringify(result.content).includes("grant="));
  assert.ok(!JSON.stringify(result.structuredContent).includes("grant="));
  // Even a stale module containing another learner's source IDs reveals no evidence.
  const other = await learner(t,createSourceAccess(randomUUID(),"test","https://example.test",storage));
  await other.store.save(own.saved());
  const otherResult = await (await other.connect()).client.snapshot({});
  assert.deepEqual(otherResult._meta.evidencePreviews[moduleId],[null,null]);
  assert.deepEqual(otherResult._meta.evidenceUrls[moduleId],[null,null]);
  available = false;
  const missing = await client.snapshot({});
  assert.deepEqual(missing._meta.evidencePreviews[moduleId],[null,null]);
  assert.deepEqual(missing._meta.evidenceUrls[moduleId],[null,null]);
});

test("citation previews support keyboard, touch, resizing, themes and source failures without altering passage text", {timeout:60000}, async t => {
  const { chromium } = await import("playwright-core");
  const { mountActivity } = await import("./module-host.mjs");
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const html = await buildWidget();
  const sourceId = randomUUID();
  const refs = Array.from({length:3}, () => ({knowledgeSourceId:sourceId,anchor:{type:"pdf",page:2}}));
  const module = {id:randomUUID(),type:"text",content:{rawText:"Study it. Study it."},knowledgeSourceRefs:refs,attempts:[]};
  const result = {content:[],structuredContent:{modules:[module]},_meta:{
    evidencePreviews:{[module.id]:[{title:"Exact document",page:2,excerpt:"Stored exact text. ".repeat(100)},{title:"Blank page",page:2,excerpt:""},null]},
    evidenceUrls:{[module.id]:["https://example.test/original#page=2","https://example.test/original#page=2",null]},
  }};
  for (const width of [360,640]) {
    const page = await browser.newPage({viewport:{width,height:800},hasTouch:true,colorScheme:"dark"});
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    let failOpen = false;
    const frame = await mountActivity(page,html,{},result,async () => result,undefined,{theme:"light"},async () => ({isError:failOpen}));
    const first = frame.getByRole("button",{name:"Source 1",exact:true});
    const second = frame.getByRole("button",{name:"Source 2",exact:true});
    const third = frame.getByRole("button",{name:"Source 3",exact:true});
    const dialog = frame.getByRole("dialog");
    await first.waitFor();
    const passage = frame.getByText(module.content.rawText,{exact:true});
    assert.equal(await passage.evaluate(el => {
      const range = document.createRange(); range.selectNodeContents(el);
      const selection = window.getSelection(); selection.removeAllRanges(); selection.addRange(range);
      return selection.toString();
    }),module.content.rawText);
    await first.hover();
    assert.equal(await dialog.count(), 0);
    await first.focus();
    assert.equal(await dialog.count(), 0);
    await first.press("Enter");
    await dialog.waitFor();
    assert.equal(await dialog.locator("blockquote").textContent(),"Stored exact text. ".repeat(100));
    assert.ok(await dialog.locator("blockquote").evaluate(el=>el.scrollHeight>el.clientHeight));
    assert.ok((await dialog.boundingBox()).height <= 360);
    assert.ok(await dialog.getByRole("button",{name:"Open original"}).evaluate(el => document.activeElement === el));
    await dialog.getByRole("button",{name:"Open original"}).press("Shift+Tab");
    await first.press("Escape");
    await dialog.waitFor({state:"hidden"});
    assert.ok(await first.evaluate(el => document.activeElement === el));
    await first.press("Enter");
    assert.ok(await dialog.getByRole("button",{name:"Open original"}).evaluate(el => document.activeElement === el));
    await second.hover();
    assert.equal(await dialog.locator("strong").textContent(),"Exact document");
    await dialog.getByRole("button",{name:"Open original"}).click();
    await page.waitForFunction(() => Boolean(window.openedSource));
    assert.equal(await page.evaluate(() => window.openedSource),"https://example.test/original#page=2");
    failOpen = true;
    await dialog.getByRole("button",{name:"Open original"}).click();
    await dialog.getByRole("status").filter({hasText:"Could not open source"}).waitFor();
    for (const theme of ["dark","light"]) {
      await page.evaluate(theme => window.changeTheme(theme),theme);
      await page.waitForTimeout(30);
      assert.equal(await first.evaluate(el => el.ownerDocument.documentElement.dataset.theme),theme);
      const bounds = await dialog.boundingBox();
      assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= width);
      assert.ok(bounds.y >= 0 && bounds.y + bounds.height <= 800);
      const colors = await dialog.evaluate(el => ({bg:getComputedStyle(el).backgroundColor,fg:getComputedStyle(el).color}));
      assert.notEqual(colors.bg,colors.fg);
    }
    await page.setViewportSize({width:width===360?640:360,height:400});
    await page.locator("iframe").evaluate(el => { el.style.height = "380px"; });
    const bounds = await dialog.boundingBox();
    assert.ok(bounds.width <= page.viewportSize().width && bounds.height <= 400);
    await dialog.getByRole("button",{name:"Close",exact:true}).focus();
    await dialog.getByRole("button",{name:"Close",exact:true}).press("Escape");
    await dialog.waitFor({state:"hidden"});
    assert.ok(await first.evaluate(el => document.activeElement === el));
    await second.tap();
    assert.equal(await dialog.locator("blockquote").textContent(),"Exact excerpt unavailable.");
    assert.ok(await dialog.getByRole("button",{name:"Open original"}).isEnabled());
    const size = await second.boundingBox();
    assert.ok(size.width>=44 && size.height>=44);
    await dialog.getByRole("button",{name:"Close",exact:true}).tap();
    await third.tap();
    assert.equal(await dialog.locator("strong").textContent(),"Source unavailable");
    assert.ok(await dialog.getByRole("button",{name:"Open original"}).isDisabled());
    assert.ok(await dialog.getByRole("button",{name:"Close",exact:true}).evaluate(el => document.activeElement === el));
    await dialog.getByRole("button",{name:"Close",exact:true}).tap();
    assert.equal(await passage.textContent(),module.content.rawText);
    assert.deepEqual(errors,[]);
    await page.close();
  }
});

test('widget answer atomically persists progress and safely replays a lost acknowledgement',async t=>{
 const key='a'.repeat(64);
 const {connect,store}=await learner(t,{noteWidgetKey:key,validateRefs:async()=>{},evidenceUrl:()=>null});
 const call=await connect();
 const created=await call('create_modules',{modules:[{type:'multipleChoice',content:{prompt:'Synthetic',choices:['A','B'],correctIndices:[0],rationale:'Because'},knowledgeSourceRefs:[{knowledgeSourceId:randomUUID()}]}]});
 const args={moduleId:created.modules[0].id,attemptId:randomUUID(),choiceIndices:[1],continue:true,widgetKey:key};
 const denied=await call.client.callTool({name:'answer_question',arguments:{...args,widgetKey:'b'.repeat(64)}});assert.equal(denied.isError,true);
 const before=(await store.load()).etag;
 const result=await call.client.callTool({name:'answer_question',arguments:args});assert.ok(!result.isError);
 assert.equal(result.structuredContent.modules[0].attempts[0].correct,false);
 assert.equal(result._meta?.evidencePreviews,undefined);
 const saved=(await store.load()).etag;assert.notEqual(saved,before);
 await call('answer_question',args);assert.equal((await store.load()).etag,saved);
 const fresh=await connect();const resumed=await fresh.snapshot();
 assert.deepEqual(resumed.continuedModuleIds,[args.moduleId]);assert.equal(resumed.modules[0].attempts.length,1);
});

test("multiple answers grade exact sets, validate selections and replay canonical attempts after reconnect", async t => {
  const { connect } = await learner(t, { validateRefs: async () => {}, evidenceUrl: () => "https://example.test/source" });
  const call = await connect();
  const question = correctIndices => ({type:'multipleChoice',content:{prompt:'Select symptoms',choices:['A','B','C'],correctIndices,rationale:'A and C'},knowledgeSourceRefs:[{knowledgeSourceId:randomUUID()}]});
  for (const invalid of [[], [0,0], [-1], [3], [0.5]]) await assert.rejects(call('create_modules',{modules:[question(invalid)]}));
  const created = await call('create_modules',{modules:[question([2,0])]});
  assert.equal('correctIndices' in created.modules[0].content,false);
  const moduleId = created.modules[0].id;
  for (const invalid of [[], [0,0], [-1], [3], [0.5]]) await assert.rejects(call('answer_question',{moduleId,attemptId:randomUUID(),choiceIndices:invalid}));
  let previousAttemptId;
  for (const [choiceIndices, correct] of [[[0],false], [[0,1,2],false], [[1],false], [[2,0],true]]) {
    const args = {moduleId,attemptId:randomUUID(),choiceIndices,...(previousAttemptId && {previousAttemptId})};
    const result = await call('answer_question',args);
    const attempt = result.modules[0].attempts.at(-1);
    assert.equal(attempt.correct,correct);
    assert.deepEqual(attempt.choiceIndices,[...choiceIndices].sort());
    const fresh = await connect();
    const replay = await fresh('answer_question',{...args,choiceIndices:[...choiceIndices].reverse()});
    assert.equal(replay.modules[0].attempts.length,result.modules[0].attempts.length);
    await assert.rejects(fresh('answer_question',{...args,choiceIndices:[1,2]}));
    previousAttemptId = args.attemptId;
  }
  assert.equal((await (await connect()).snapshot()).modules[0].attempts.length,4);
});

test("HTTP server and Desktop relay remove browsing; summary and question completion persist independent attempts", async t => {
  const widgetKey = "a".repeat(64);
  const {connect, saved} = await learner(t, {noteWidgetKey:widgetKey,validateRefs:async()=>{},evidenceUrl:()=>null});
  const call = await connect();
  for (const client of [call.client, (await connect(true)).client]) {
    const tools = (await client.listTools()).tools;
    assert.ok(tools.some(tool => tool.name === "create_modules"));
    assert.deepEqual(tools.find(tool => tool.name === "answer_question")._meta.ui.visibility, ["app"]);
    for (const name of ["resume_study", "show_module"]) {
      assert.ok(!tools.some(tool => tool.name === name));
      assert.equal((await client.callTool({name,arguments:{}})).isError,true);
    }
  }
  const knowledgeSourceRefs = [{knowledgeSourceId:randomUUID()}];
  const created = await call("create_modules",{modules:[
    {type:"text",content:{rawText:"Read this"},knowledgeSourceRefs},
    {type:"multipleChoice",content:{prompt:"Choose",choices:["A","B"],correctIndices:[0],rationale:"A"},knowledgeSourceRefs}
  ]});
  const summary = {moduleId:created.modules[0].id,attemptId:randomUUID(),continue:true,widgetKey};
  const question = {moduleId:created.modules[1].id,attemptId:randomUUID(),choiceIndices:[1],continue:true,widgetKey};
  await call("answer_question",summary);
  assert.deepEqual(saved().modules.attempts.map(a=>a.choiceIndices),[[]]);
  await call("answer_question",question);
  for (const args of [summary,question]) await call("answer_question",args);
  assert.deepEqual(saved().modules.attempts.map(a=>a.id),[summary.attemptId,question.attemptId]);
  assert.deepEqual(saved().modules.batches[0].continuedModuleIds,created.modules.map(m=>m.id));
  await assert.rejects(call("answer_question",{...summary,choiceIndices:[0]}));
  await assert.rejects(call("answer_question",{...question,choiceIndices:undefined}));
});

test("completion attempts reject skipped modules and permit ordered retries", async t => {
  const widgetKey = 'a'.repeat(64);
  const { connect, saved } = await learner(t, {noteWidgetKey:widgetKey, validateRefs:async()=>{}, evidenceUrl:()=>"https://example.test/source"});
  const call = await connect();
  const { modules } = await call('create_modules', {modules:['First','Second'].map(text=>({type:'text',content:{rawText: text},knowledgeSourceRefs:[{knowledgeSourceId:randomUUID()}]}))});
  const first={moduleId:modules[0].id,attemptId:randomUUID(),continue:true,widgetKey};
  const second={moduleId:modules[1].id,attemptId:randomUUID(),continue:true,widgetKey};
  assert.equal((await call.client.callTool({name:'answer_question',arguments:second})).isError,true);
  assert.equal(saved().modules.attempts.length,0);
  await call('answer_question',first);
  await call('answer_question',second);
  await call('answer_question',first);
  await call('answer_question',second);
  assert.deepEqual(saved().modules.attempts.map(a=>a.id),[first.attemptId,second.attemptId]);
});

test("visualizer stores exact source, replays Continue and validates the whole batch", async t => {
  const widgetKey = "a".repeat(64);
  const access = { validateRefs: async () => {}, noteWidgetKey: widgetKey };
  const {connect} = await learner(t, access);
  const call = await connect();
  const draft = {type:"visualizer", knowledgeSourceRefs:[{knowledgeSourceId:randomUUID()}],
    content:{title:"Radius",description:"The circle grows.",html:circle}};
  const create = html => call("create_modules",{modules:[{...draft,content:{...draft.content,html}}]});
  for (const invalid of ["<figure>", "<figure/>", "<form/>", "<svg><image/></svg>", '<svg style="color:red"/>', " ".repeat(32769), "<figure>" + circle.repeat(25) + "</figure>"])
    await assert.rejects(create(invalid));
  assert.deepEqual((await call.snapshot()).modules, []);
  const [saved] = (await create(steps)).modules;
  assert.deepEqual(saved.attempts, []);
  const fresh = await connect();
  assert.deepEqual((await fresh("create_modules",{modules:[{...draft,content:{...draft.content,html:steps}}]})).modules,[saved]);
  assert.equal(saved.content.html,steps);
  const args = {moduleId:saved.id,attemptId:randomUUID(),widgetKey,continue:true};
  await assert.rejects(fresh("answer_question",{moduleId:saved.id,attemptId:args.attemptId}));
  await fresh("answer_question",args);
  assert.equal((await fresh("answer_question",args)).modules[0].attempts.length,1);
  const other = await (await learner(t, access)).connect();
  await assert.rejects(other("answer_question",args),/unavailable/i);
});

test("a completion adds one targeted question even when a resumed tutor phrases it differently", async t => {
  const {connect} = await learner(t, {validateRefs: async () => {}, evidenceUrl: () => null});
  const call = await connect();
  const ref = {knowledgeSourceId: randomUUID()};
  const question = prompt => ({type: "freeText", content: {prompt, criteria: "Explain the prediction"}, knowledgeSourceRefs: [ref]});
  const {sessionId, modules: [first]} = await call("create_modules", {modules: [question("Predict what happens after release.")]});
  const next = {sessionId, requestId: first.id, modules: [question("At release, what sideways speed does the spanner already have?")]};
  await assert.rejects(call("create_modules", next), /not completed/);
  await call("answer_question", {moduleId: first.id, attemptId: randomUUID(), answer: "Behind"});
  const saved = await call("create_modules", next);
  const replay = await (await connect())("create_modules", {...next, modules: [question("What could change its speed?")]});
  assert.deepEqual(replay.modules.map(m => m.id), saved.modules.map(m => m.id));
  assert.equal(replay.modules.length, 2);
  assert.equal(replay.modules[1].content.prompt, next.modules[0].content.prompt);
});

test("grouped append requires the saved tail and its predecessors to be complete", async t => {
  const widgetKey = "a".repeat(64);
  const { connect } = await learner(t, { validateRefs: async () => {}, evidenceUrl: () => null, noteWidgetKey: widgetKey });
  const call = await connect();
  const knowledgeSourceRefs = [{ knowledgeSourceId: randomUUID() }];
  const reading = { type: "text", content: { rawText: "Lesson material." }, knowledgeSourceRefs };
  const question = { type: "freeText", content: { prompt: "Why?", criteria: "Explain." }, knowledgeSourceRefs };
  const modules = [reading, question];
  const { sessionId, modules: [first, tail] } = await call("create_modules", { modules });
  await call("answer_question", { moduleId: tail.id, attemptId: randomUUID(), answer: "Saved out of order." });
  const append = { sessionId, requestId: tail.id, modules };
  await assert.rejects(call("create_modules", append));
  assert.deepEqual((await call("show_session", { sessionId })).modules.map(module => module.id), [first.id, tail.id]);

  await call("answer_question", { moduleId: first.id, attemptId: randomUUID(), continue: true, widgetKey });
  const saved = await call("create_modules", append);
  assert.deepEqual(saved.modules.map(module => module.type), ["text", "freeText", "text", "freeText"]);
  assert.deepEqual((await call("create_modules", append)).modules, saved.modules);

  const legacy = await call("create_modules", { requestId: randomUUID(), modules });
  const lockedTail = legacy.modules.at(-1);
  await call("answer_question", { moduleId: lockedTail.id, attemptId: randomUUID(), answer: "Legacy answer." });
  const single = await call("create_modules", { sessionId: legacy.sessionId, requestId: lockedTail.id, modules: [question] });
  assert.deepEqual(single.modules.map(module => module.type), ["text", "freeText", "freeText"]);
});

test("a completed section queues its next reading and checks in one replay-safe append", async t => {
  const widgetKey = "a".repeat(64);
  const { connect } = await learner(t, { validateRefs: async () => {}, evidenceUrl: () => null, noteWidgetKey: widgetKey });
  const call = await connect();
  const knowledgeSourceRefs = [{ knowledgeSourceId: randomUUID() }];
  const reading = rawText => ({ type: "text", content: { rawText }, knowledgeSourceRefs });
  const question = prompt => ({ type: "freeText", content: { prompt, criteria: "Explain why." }, knowledgeSourceRefs });
  const { sessionId, modules: [first] } = await call("create_modules", { modules: [question("How do the levels match?")] });
  const next = { sessionId, requestId: first.id, modules: [
    reading("A difference in level puts pressure on the gate."),
    { type: "multipleChoice", content: { prompt: "When can the gate open?", choices: ["Levels match", "Levels differ"], correctIndices: [0], rationale: "Equal levels release the pressure difference." }, knowledgeSourceRefs },
    question("What would happen if the gate opened early?"),
  ] };
  await assert.rejects(call("create_modules", next), /not completed/);
  const attemptId = randomUUID();
  await call("answer_question", { moduleId: first.id, attemptId, answer: "Water enters until they match." });
  await call("mark_attempt", { moduleId: first.id, attemptId,
    assessment: { outcome: "correct", feedback: "The inflow equalizes the levels.", explanation: false } });
  const saved = await call("create_modules", next);
  assert.deepEqual(saved.modules.map(m => m.type), ["freeText", "text", "multipleChoice", "freeText"]);
  assert.deepEqual(saved.continuedModuleIds, [first.id]);
  assert.equal(saved.questionCount, 3);
  assert.equal(saved.lastModuleId, saved.modules.at(-1).id);
  const fresh = await connect();
  const replay = await fresh("create_modules", next);
  assert.deepEqual(replay.modules, saved.modules);
  const reopened = await fresh("show_session", { sessionId });
  assert.deepEqual(reopened.modules, saved.modules);
  assert.equal(reopened.questionCount, 3);
  assert.equal(reopened.modules[0].attempts[0].assessment.outcome, "correct");
  const [, explanation, check] = reopened.modules;
  const choice = { moduleId: check.id, attemptId: randomUUID(), choiceIndices: [0], continue: true, widgetKey };
  await assert.rejects(fresh("answer_question", choice), /previous module/);
  await fresh("answer_question", { moduleId: explanation.id, attemptId: randomUUID(), continue: true, widgetKey });
  const answered = await fresh("answer_question", choice);
  assert.equal(answered.modules[0].attempts[0].correct, true);
  await assert.rejects(fresh("create_modules", { ...next, requestId: check.id }), /last module/);
  assert.equal((await fresh("show_session", { sessionId })).modules.length, 4);

  const written = reopened.modules.at(-1);
  await fresh("answer_question", { moduleId: written.id, attemptId: randomUUID(),
    answer: "Pressure would push on the gate.", continue: true, widgetKey });
  const quickCheck = { ...next.modules[1], content: { ...next.modules[1].content,
    prompt: "Which gate opens when the chamber reaches the upper level?",
    choices: ["Upper gate", "Lower gate"], rationale: "The upper gate opens when the levels match." } };
  const quickSection = { sessionId, requestId: written.id, modules: [reading("The upper gate opens last."), quickCheck] };
  const queued = await fresh("create_modules", quickSection);
  assert.deepEqual(queued.modules.slice(4).map(module => module.type), ["text", "multipleChoice"]);
  assert.deepEqual((await fresh("create_modules", quickSection)).modules, queued.modules);
  assert.equal(queued.questionCount, 4);
  const [quickReading, quickQuestion] = queued.modules.slice(4);
  await fresh("answer_question", { moduleId: quickReading.id, attemptId: randomUUID(), continue: true, widgetKey });
  const finished = await fresh("answer_question", { moduleId: quickQuestion.id, attemptId: randomUUID(),
    choiceIndices: [0], continue: true, widgetKey });
  assert.equal(finished.modules[0].attempts[0].correct, true);
});

test("grouped appends accept flexible concept shapes while preserving cap, completion, ownership and idempotency", async t => {
  const widgetKey = "a".repeat(64);
  const access = { validateRefs: async () => {}, evidenceUrl: () => null, noteWidgetKey: widgetKey };
  const { connect } = await learner(t, access);
  const call = await connect();
  const knowledgeSourceRefs = [{ knowledgeSourceId: randomUUID() }];
  const reading = rawText => ({ type: "text", content: { rawText }, knowledgeSourceRefs });
  const diagram = title => ({ type: "visualizer", content: { title, description: "Diagram.", html: "<!doctype html><html lang='en'><body><p>Diagram</p></body></html>" }, knowledgeSourceRefs });
  const choice = prompt => ({ type: "multipleChoice", content: { prompt, choices: ["A", "B"], correctIndices: [0], rationale: "A follows the rule." }, knowledgeSourceRefs });
  const written = prompt => ({ type: "freeText", content: { prompt, criteria: "State the rule." }, knowledgeSourceRefs });

  // Operational 12-module cap applies to initial creation.
  await assert.rejects(call("create_modules", { modules: Array.from({ length: 13 }, (_, i) => reading(`Item ${i}`)) }));

  const { sessionId, modules: [first] } = await call("create_modules", { modules: [written("Initial check?")] });
  await call("answer_question", { moduleId: first.id, attemptId: randomUUID(), answer: "Initial answer.", continue: true, widgetKey });

  // Operational 12-module cap applies to grouped appends.
  await assert.rejects(call("create_modules", { sessionId, requestId: first.id, modules: Array.from({ length: 13 }, (_, i) => reading(`Extra ${i}`)) }));

  // Two learning modules + two checks (4 modules) at completed tail.
  const fourModuleSection = { sessionId, requestId: first.id, modules: [reading("Concept rule."), diagram("Concept flow"), choice("Recall the rule?"), written("Apply the rule.")] };
  const afterFour = await call("create_modules", fourModuleSection);
  assert.deepEqual(afterFour.modules.map(m => m.type), ["freeText", "text", "visualizer", "multipleChoice", "freeText"]);
  assert.equal(afterFour.questionCount, 3);
  // Completion-key replay is idempotent even when rephrased on resume.
  const replayedFour = await (await connect())("create_modules", { ...fourModuleSection, modules: [reading("Rephrased."), choice("Rephrased?")] });
  assert.deepEqual(replayedFour.modules.map(m => m.id), afterFour.modules.map(m => m.id));

  // Incomplete predecessor rejects a grouped append for the new multi-check shape.
  const [, textMod, visMod, choiceMod, writtenMod] = afterFour.modules;
  await call("answer_question", { moduleId: textMod.id, attemptId: randomUUID(), continue: true, widgetKey });
  await call("answer_question", { moduleId: writtenMod.id, attemptId: randomUUID(), answer: "Applied." });
  const twoChecks = { sessionId, requestId: writtenMod.id, modules: [choice("Follow-up choice?"), written("Follow-up written.")] };
  await assert.rejects(call("create_modules", twoChecks), /previous modules/);

  // Complete remaining predecessors, then append two checks without a leading teaching module.
  await call("answer_question", { moduleId: visMod.id, attemptId: randomUUID(), continue: true, widgetKey });
  await call("answer_question", { moduleId: choiceMod.id, attemptId: randomUUID(), choiceIndices: [0], continue: true, widgetKey });
  const afterChecks = await call("create_modules", twoChecks);
  assert.deepEqual(afterChecks.modules.slice(5).map(m => m.type), ["multipleChoice", "freeText"]);
  assert.equal(afterChecks.questionCount, 5);

  // Two written checks appended together at completed tail.
  const [nextChoice, nextWritten] = afterChecks.modules.slice(5);
  await call("answer_question", { moduleId: nextChoice.id, attemptId: randomUUID(), choiceIndices: [0], continue: true, widgetKey });
  await call("answer_question", { moduleId: nextWritten.id, attemptId: randomUUID(), answer: "Follow-up.", continue: true, widgetKey });
  const twoWritten = { sessionId, requestId: nextWritten.id, modules: [written("Probe one?"), written("Probe two?")] };
  const afterWritten = await call("create_modules", twoWritten);
  assert.deepEqual(afterWritten.modules.slice(7).map(m => m.type), ["freeText", "freeText"]);

  // Fresh non-completion requestId rejects different modules on reuse.
  const freshId = randomUUID();
  await call("create_modules", { sessionId, requestId: freshId, modules: [reading("Added note.")] });
  await assert.rejects(call("create_modules", { sessionId, requestId: freshId, modules: [reading("Different note.")] }), /Request ID already used/);

  // Another learner cannot append to this session.
  const other = await (await learner(t, access)).connect();
  await assert.rejects(other("create_modules", { sessionId, requestId: randomUUID(), modules: [reading("Unauthorized.")] }), /Session unavailable/);
});

test("session append retries, early learner events, reconnect and stale replies", { skip: !process.env.SUPERVISOR_SEARCH_TEST_URL }, async t => {
  process.env.DATABASE_URL = process.env.SUPERVISOR_SEARCH_TEST_URL;
  const userId = randomUUID(), widgetKey = "a".repeat(64);
  const access = { userId, noteWidgetKey: widgetKey, validateRefs: async () => {}, evidenceUrl: () => null };
  const { connect } = await learner(t, access);
  const call = await connect();
  const question = { type: "freeText", content: { prompt: "Explain gravity", criteria: "Name the inward acceleration" }, knowledgeSourceRefs: [{ knowledgeSourceId: randomUUID() }] };
  const create = { modules: [question], requestId: randomUUID() };
  const first = await call("create_modules", create);
  const { sessionId } = first, moduleId = first.modules[0].id;
  assert.equal((await call("create_modules", create)).sessionId, sessionId);
  assert.notEqual((await call("create_modules", { ...create, requestId: randomUUID() })).sessionId, sessionId);
  const append = { sessionId, modules: [{ type: "text", content: { rawText: "Second" } }], requestId: randomUUID() };
  await Promise.all([call("create_modules", append), call("create_modules", append), call("create_modules", { ...append, requestId: randomUUID() })]);
  assert.equal((await call("show_session", {sessionId})).modules.length, 3);
  const other = await (await learner(t, { ...access, userId: randomUUID() })).connect();
  for (const [tool, args] of [["show_session",{sessionId}],["poll_session_events",{sessionId,waitMs:0}],["create_modules",append]]) await assert.rejects(other(tool,args));
  const id = randomUUID();
  const answer = { moduleId, attemptId: id, answer: "It points inward" };
  await call("answer_question", answer);
  await call("answer_question", answer);
  const poll = (caller, cursor = 0, waitMs = 0) => caller("poll_session_events", {sessionId,cursor,waitMs});
  const early = await poll(call);
  assert.equal(early.events.length, 1);
  assert.equal(early.events[0].payload.attempt.answer, answer.answer);
  assert.equal(early.events[0].payload.question.criteria, question.content.criteria);
  assert.deepEqual(await poll(await connect()), early);
  assert.deepEqual(await poll(call, early.cursor, 80), {events:[],cursor:early.cursor});
  const note = { widgetKey, noteId: randomUUID(), passage: {moduleId,field:"prompt",start:0,end:7,quote:"Explain"}, message:{id:randomUUID(),body:"Why?"} };
  await call("save_note", note);
  const initial = await poll(call,early.cursor);
  assert.equal(initial.events[0].payload.message.body,"Why?");
  await call("save_note", {...note,message:{...note.message,previousBody:"Why?",body:"Which direction?"}});
  const reply = {noteId:note.noteId,message:{id:randomUUID(),body:"Toward the planet."}};
  await assert.rejects(call("reply_to_note",reply));
  await assert.rejects(call("reply_to_note",{...reply,eventCursor:initial.cursor}));
  const edited = await poll(call,initial.cursor);
  for (let i=0;i<2;i++) await call("reply_to_note",{...reply,message:{...reply.message,id:randomUUID()},eventCursor:edited.cursor});
  assert.deepEqual((await call("show_session",{sessionId})).notes[0].messages.map(m=>m.body),["Which direction?","Toward the planet."]);
});

test("the original session shows feedback and appended work while the learner types", { skip: !process.env.SUPERVISOR_SEARCH_TEST_URL }, async t => {
  process.env.DATABASE_URL = process.env.SUPERVISOR_SEARCH_TEST_URL;
  const { chromium } = await import("playwright-core");
  const { mountActivity } = await import("./module-host.mjs");
  const widgetKey = "e".repeat(64);
  const { connect } = await learner(t, { userId: randomUUID(), noteWidgetKey: widgetKey, validateRefs: async () => {}, evidenceUrl: () => null }, await buildWidget());
  const call = await connect();
  const question = prompt => ({type:"freeText",content:{prompt,criteria:"Name the direction"},knowledgeSourceRefs:[{knowledgeSourceId:randomUUID()}]});
  const created = await call.client.callTool({name:"create_modules",arguments:{modules:[question("First direction"),question("Second direction")]}});
  const { sessionId, modules } = created.structuredContent;
  const noteId = randomUUID();
  await call("save_note",{widgetKey,noteId,passage:{moduleId:modules[0].id,field:"prompt",start:0,end:5,quote:"First"},message:{id:randomUUID(),body:"Which reference frame?"}});
  const opening = await call.client.callTool({name:"show_session",arguments:{sessionId}});
  const html = (await call.client.readResource({uri:"ui://supervisor/modules.html"})).contents[0].text;
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({viewport:{width:360,height:650}});
  let messages = 0;
  const frame = await mountActivity(page,html,{},opening,args=>call.client.callTool(args),()=>{messages++;return {};});
  const first = frame.getByRole("textbox",{name:"Your answer",exact:true}).first();
  await first.fill("Inward");
  await first.press("Control+Enter");
  await frame.getByRole("button",{name:"Awaiting feedback"}).waitFor();
  if (process.env.SUPERVISOR_MARK_EVIDENCE) await page.screenshot({path:process.env.SUPERVISOR_MARK_EVIDENCE+"/session-pending.png"});
  const second = frame.locator('[data-module-id="'+modules[1].id+'"] textarea');
  assert.equal(await second.count(),0);
  const saved = await call("show_session",{sessionId});
  const attempt = saved.modules[0].attempts[0];
  const mark = await call("mark_attempt",{moduleId:modules[0].id,attemptId:attempt.id,assessment:{outcome:"correct",feedback:"It accelerates inward.",explanation:false}});
  assert.equal(mark.questionCount, 2);
  assert.equal(mark.lastModuleId, modules[1].id);
  await frame.getByText("It accelerates inward.",{exact:true}).waitFor();
  await second.fill("unfinished reasoning");
  const before = await second.evaluate(el => {
    el.setSelectionRange(3,9);
    window.scrollTo(0,100);
    return window.scrollY;
  });
  await call("create_modules",{sessionId,requestId:randomUUID(),modules:[question("Third direction")]});
  assert.deepEqual(await second.evaluate(el=>[el===document.activeElement,el.value,el.selectionStart,el.selectionEnd,scrollY]),[true,"unfinished reasoning",3,9,before]);
  await second.press("Control+Enter");
  await frame.getByRole("button",{name:"Awaiting feedback"}).waitFor();
  const secondSaved = await call("show_session",{sessionId});
  await call("mark_attempt",{moduleId:modules[1].id,attemptId:secondSaved.modules[1].attempts[0].id,assessment:{outcome:"partial",feedback:"Keep working on this.",explanation:false}});
  await frame.getByText("Third direction",{exact:true}).waitFor();
  await frame.locator("mark").first().click();
  const box = frame.getByRole("textbox",{name:"Reply to thread"});
  await box.fill("another question in progress");
  const noteScroll = await box.evaluate(el => { el.setSelectionRange(2,7); return scrollY; });
  const events = await call("poll_session_events",{sessionId,waitMs:0});
  const eventCursor = events.events.find(e=>e.payload.noteId===noteId).cursor;
  await call("reply_to_note",{noteId,eventCursor,message:{id:randomUUID(),body:"Use the planet as the reference."}});
  await frame.getByText("Use the planet as the reference.",{exact:true}).waitFor();
  assert.deepEqual(await box.evaluate(el=>[el===document.activeElement,el.value,el.selectionStart,el.selectionEnd,scrollY]),[true,"another question in progress",2,7,noteScroll]);
  assert.equal(messages,0);
});

test("resume preserves learner order, marking and requested additions across interrupted Blob writes", { skip: !process.env.SUPERVISOR_SEARCH_TEST_URL }, async t => {
  process.env.DATABASE_URL = process.env.SUPERVISOR_SEARCH_TEST_URL;
  let state = {}, revision = 0, interrupt = false;
  const store = { load: async () => ({session: state, etag: String(revision)}), save: async (next, etag) => {
    if (etag !== String(revision)) throw new BlobPreconditionFailedError();
    state = structuredClone(next); revision++;
    if (interrupt) throw Error("Interrupted after Blob commit");
  }};
  const widgetKey = "a".repeat(64);
  const userId = randomUUID();
  const {connect} = await learner(t,{userId,noteWidgetKey:widgetKey,validateRefs:async()=>{},evidenceUrl:()=>null},"",store);
  const call = await connect();
  const question = prompt => ({type:"freeText",content:{prompt,criteria:"Explain"},knowledgeSourceRefs:[{knowledgeSourceId:randomUUID()}]});
  const {modules, sessionId} = await call("create_modules",{modules:[question("First"),question("Second")]});
  const [one,two] = modules.map(m=>m.id);
  const a = randomUUID(), b = randomUUID();
  interrupt = true;
  await assert.rejects(call("answer_question",{moduleId:one,attemptId:a,answer:"First answer"}));
  await assert.rejects(call("answer_question",{moduleId:one,attemptId:randomUUID(),previousAttemptId:a,continue:true,widgetKey}));
  interrupt = false;
  const noteId = randomUUID();
  await call("save_note",{noteId,widgetKey,passage:{moduleId:two,field:"prompt",start:0,end:6,quote:"Second"},message:{id:randomUUID(),body:"Explain this?"}});
  await call("answer_question",{moduleId:two,attemptId:b,answer:"Second answer"});
  const poll = async () => (await connect())("poll_session_events",{sessionId,waitMs:0});
  assert.deepEqual((await poll()).events.map(e=>e.payload.attempt?.id ?? e.payload.noteId ?? e.payload.moduleId),[a,one,noteId,b]);
  const assessment = {outcome:"correct",feedback:"Saved feedback",explanation:false};
  interrupt = true;
  await assert.rejects(call("mark_attempt",{moduleId:one,attemptId:a,assessment}));
  const replay = await poll();
  assert.deepEqual(replay.events[0].payload.attempt.assessment,assessment);
  assert.equal(replay.events[0].handled,true);
  assert.equal(replay.events.length,4);
  assert.deepEqual(await call("poll_session_events",{sessionId,cursor:replay.cursor,waitMs:0}),{events:[],cursor:replay.cursor});
  interrupt = false;
  await call("mark_attempt",{moduleId:one,attemptId:a,assessment});
  await call("mark_attempt",{moduleId:two,attemptId:b,assessment});
  assert.equal((await call("show_session",{sessionId})).modules.length,2);
  // Simulate a lesson written before marking stopped requesting additions.
  const legacyId = randomUUID(), requestId = randomUUID();
  const original = state.modules.attempts.find(attempt => attempt.id === a);
  original.appendRequestId = requestId;
  original.assessment.followUp = "Which direction?";
  state.modules.attempts.push({...original,id:legacyId,answer:"  Inward.",previousAttemptId:a,assisted:true,
    assessment:{outcome:"correct",feedback:"Yes.",explanation:false}});
  revision++;
  const {default: postgres} = await import("postgres");
  const db = postgres(process.env.DATABASE_URL);
  t.after(() => db.end());
  await db`insert into session_events(user_id,session_id,event_key,payload) values
    (${userId},${sessionId},${"append/" + requestId},'{"append":true}')`;
  assert.equal((await poll()).events.some(event => event.payload.append),false);
  assert.deepEqual(await call("poll_session_events",{sessionId,cursor:replay.cursor,waitMs:0}),{events:[],cursor:replay.cursor});
  for (const [field,start,quote] of [["followUp:"+a,6,"direction"],["answer:"+legacyId,2,"Inward"]]) {
    await call("save_note",{noteId:randomUUID(),widgetKey,passage:{moduleId:one,field,start,end:start+quote.length,quote},
      message:{id:randomUUID(),body:"Saved passage"}});
  }
  const reopened = await (await connect())("show_session",{sessionId});
  assert.deepEqual(reopened.modules[0].attempts.map(attempt => attempt.answer),["First answer","  Inward."]);
  assert.equal(reopened.modules[0].attempts[0].assessment.followUp,"Which direction?");
  assert.deepEqual(reopened.notes.filter(n=>n.moduleId===one).map(n=>[n.field,n.start]).sort(),[["answer:"+legacyId,2],["followUp:"+a,6]]);
  await assert.rejects(call("create_modules",{sessionId,requestId,modules:[question("Obsolete follow-up")]}),/expired/i);
  assert.equal((await call("show_session",{sessionId})).modules.length,2);
  const append = {sessionId,requestId:randomUUID(),modules:[question("Requested practice")]};
  assert.equal((await call("create_modules",append)).modules.length,3);
  assert.equal((await call("create_modules",append)).modules.length,3);
  state.modules.attempts.find(attempt => attempt.id === a).appendRequestId = append.requestId;
  revision++;
  assert.equal((await call("create_modules",append)).modules.length,3);
  assert.equal((await poll()).events.filter(e=>e.payload.append).length,0);
});

test("idle refresh of a large lesson avoids transferring its Blob body", {skip: !process.env.SUPERVISOR_SEARCH_TEST_URL}, async t => {
  process.env.DATABASE_URL = process.env.SUPERVISOR_SEARCH_TEST_URL;
  let state = {}, revision = 0, bytes = 0, checks = 0;
  const store = {
    load: async () => { const body = JSON.stringify(state); bytes += Buffer.byteLength(body); return {session: JSON.parse(body),etag:String(revision)}; },
    unchanged: async etag => {checks++; return etag === String(revision);},
    save: async next => {state = next; revision++;}
  };
  const {connect} = await learner(t,{userId:randomUUID(),validateRefs:async()=>{},evidenceUrl:()=>null},"",store);
  const call = await connect();
  const {sessionId} = await call("create_modules",{modules:Array.from({length:12},()=>({type:"text",content:{rawText:"x".repeat(200000)}}))});
  const start = bytes;
  const open = await call.client.callTool({name:"show_session",arguments:{sessionId}});
  const full = bytes-start;
  const baseline = bytes;
  for (let i=0;i<10;i++) await call("show_session",{sessionId,version:open._meta.version});
  const idleBytes = bytes-baseline;
  assert.equal(checks,10); assert.equal(idleBytes,0);
  await call("poll_session_events",{sessionId,waitMs:0});
  const polled = bytes;
  for (let i=0;i<5;i++) await call("poll_session_events",{sessionId,waitMs:0});
  assert.equal(bytes-polled,0);
  assert.ok(full>=2400000);
  t.diagnostic("Synthetic Blob body bytes: full read " + full + ", ten idle checks " + idleBytes + ", five warm host polls " + (bytes-polled));
});
