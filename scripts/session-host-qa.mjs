// Run with a disposable SUPERVISOR_SEARCH_TEST_URL and an authenticated Claude Code installation.
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import { appendFileSync, existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { BlobPreconditionFailedError } from "@vercel/blob";

const sourceId = "b6aeaa15-d764-4cf5-b464-11d0adedcc80";
const databaseUrl = process.env.SUPERVISOR_SEARCH_TEST_URL;
if (!databaseUrl) throw Error("Set SUPERVISOR_SEARCH_TEST_URL to a disposable migrated database.");
if (process.argv[2] === "serve") {
  process.env.DATABASE_URL = databaseUrl;
  const { createServer } = await import(pathToFileURL(process.argv[3]));
  const widgetKey = "a".repeat(64);
  const readPages = async () => ({ title: "Orbital motion", pages: [],
    content: "Gravity accelerates a satellite toward the planet. Sideways velocity carries it forward as it falls. Slowing down lowers the opposite side of its orbit." });
  const access = { userId: process.argv[5], noteWidgetKey: widgetKey, origin: "http://localhost",
    readPages, validateRefs: async () => readPages, evidenceUrl: () => null };
  const stateFile = process.argv[4] + ".json";
  let session = existsSync(stateFile) ? JSON.parse(readFileSync(stateFile,"utf8")) : {};
  let revision = 0;
  const log = message => appendFileSync(process.argv[4], new Date().toISOString() + " " + message + "\n");
  const store = { load: async () => ({ session, etag: String(revision) }), save: async (next, etag) => {
    if (etag !== String(revision)) throw new BlobPreconditionFailedError();
    const firstSave = !session.modules;
    session = next;
    writeFileSync(stateFile + ".tmp", JSON.stringify(session));
    renameSync(stateFile + ".tmp",stateFile);
    revision++;
    if (firstSave) setTimeout(() => interact().catch(error => log(error.message)), 25000);
  } };
  const learner = new Client({ name: "synthetic-learner", version: "1" });
  const [local, remote] = InMemoryTransport.createLinkedPair();
  await createServer(store, "", access).connect(remote);
  await learner.connect(local);
  async function interact() {
    const first = session.modules.batches[0];
    const m = first.modules.find(m => m.type === "freeText");
    if (!m) throw Error("The host did not create a written question.");
    const call = async (name, args) => {
      const result = await learner.callTool({ name, arguments: args });
      if (result.isError) throw Error(name + " failed: " + result.content[0].text);
      log("learner saved " + name);
    };
    await call("answer_question", { moduleId: m.id, attemptId: randomUUID(),
      answer: "Gravity accelerates it inward while sideways velocity carries it forward. It constantly falls around the planet; slowing it lowers the far side of the orbit." });
    await call("save_note", { widgetKey, noteId: randomUUID(), message: { id: randomUUID(), body: "What changes if the satellite slows down?" },
      passage: { moduleId: m.id, field: "prompt", start: 0, end: 5, quote: m.content.prompt.slice(0, 5) } });
  }
  const transport = new StdioServerTransport();
  await createServer(store, "", access).connect(transport);
  const receive = transport.onmessage;
  const calls = new Map();
  transport.onmessage = (message, ...args) => {
    if (message.method === "tools/call") calls.set(message.id, message.params);
    receive(message, ...args);
  };
  const send = transport.send.bind(transport);
  transport.send = async response => {
    const call = calls.get(response.id);
    if (call) {
      const data = response.result?.structuredContent;
      const status = response.result?.isError || response.error ? "failed" : "ok";
      const info = call.name === "poll_session_events" ? " events=" + data?.events?.length :
        call.name === "create_modules" ? " " + (call.arguments.sessionId ? "append" : "start") + " modules=" + data?.modules?.length : "";
      let detail = "";
      if (call.name === "mark_attempt" && status === "ok") {
        detail = " decision=" + call.arguments.appendRequested + (data.requestId ? " requestId=" + data.requestId : "");
      }
      if (call.name === "poll_session_events") {
        const pending = data?.events?.find(event => event.payload.append && !event.handled);
        if (pending) detail = " replay=" + pending.requestId;
      }
      if (call.name === "create_modules" && call.arguments.sessionId) detail = " requestId=" + call.arguments.requestId;
      log("host " + call.name + " " + status + info + detail);
      if (call.name === "mark_attempt" && status === "ok" && process.env.QA_PHASE === "initial") {
        // Lose the acknowledgement and the host process immediately after the durable mark.
        log("interrupt before mark acknowledgement");
        writeFileSync(process.argv[4] + ".interrupt", "mark committed");
        process.exit(0);
      }
      if (call.name === "create_modules" && call.arguments.sessionId && status === "ok" && data.modules.length === 3) {
        const second = session.modules.batches[0].modules[1];
        if (!session.modules.attempts.some(a => a.moduleId === second.id)) {
          const saved = await learner.callTool({name:"answer_question",arguments:{moduleId:second.id,attemptId:randomUUID(),answer:"Gravity points inward. Slowing reduces sideways travel and lowers the opposite side of the orbit."}});
          if (saved.isError) throw Error("Second answer failed");
          log("learner saved second answer");
        }
      }
      calls.delete(response.id);
    }
    return send(response);
  };
} else {
  const dir = await mkdtemp(resolve("node_modules/.session-host-"));
  try {
    const bundle = join(dir, "server.mjs");
    await build({ entryPoints: ["pilot/server.ts"], bundle: true, platform: "node", packages: "external", format: "esm", outfile: bundle });
    const config = join(dir, "config.json");
    await writeFile(config, JSON.stringify({ mcpServers: { supervisor: { command: process.execPath,
      args: [resolve("scripts/session-host-qa.mjs"), "serve", bundle, join(dir, "events.log"), randomUUID()] } } }));
    const prompt = "Tutor me on orbital motion with Supervisor using my saved source " + sourceId +
      ". Start with two written questions. As I work on the second, add a third question based on my first answer.";
    const eventsFile = join(dir,"events.log");
    async function run(phase, input) {
      const child = spawn("claude", ["-p", input, "--strict-mcp-config", "--mcp-config", config, "--no-session-persistence",
        "--setting-sources", "", "--tools", "", "--allowedTools", ...["read_knowledge_source","create_modules","poll_session_events","mark_attempt","reply_to_note","show_session"].map(name => "mcp__supervisor__" + name)], {cwd:dir, stdio:"inherit", env:{...process.env,QA_PHASE:phase}, timeout:300000});
      const interrupt = phase === "initial" ? setInterval(() => {
        if (existsSync(eventsFile + ".interrupt")) child.kill("SIGKILL");
      }, 25) : undefined;
      try {
        return await new Promise((done,reject) => { child.once("exit",(code,signal) => done(signal ?? code)); child.once("error",reject); });
      } finally { clearInterval(interrupt); }
    }
    assert.equal(await run("initial",prompt + " Three questions total."),"SIGKILL");
    const saved = JSON.parse(await readFile(eventsFile + ".json","utf8"));
    assert.equal(saved.modules.batches[0].modules.length,2);
    const requestId = saved.modules.attempts[0]?.appendRequestId;
    assert.ok(requestId,"Host must explicitly record the requested third question before interruption");
    const sessionId = saved.modules.batches[0].sessionId;
    assert.equal(await run("resume","Resume my Supervisor orbital motion lesson " + sessionId + ". Keep the planned total of three questions."),0);
    const final = JSON.parse(await readFile(eventsFile + ".json","utf8"));
    assert.equal(final.modules.batches.length,1);
    assert.equal(final.modules.batches[0].modules.length,3);
    assert.equal(new Set(final.modules.batches[0].modules.map(m => m.content.prompt?.trim().toLowerCase())).size,3);
    assert.equal(final.modules.batches[0].sessionId,sessionId);
    assert.ok(final.modules.batches[0].requests["append/" + requestId]);
    const transcript = await readFile(join(dir, "events.log"), "utf8");
    console.log(transcript);
    for (const expected of ["host poll_session_events ok events=0", "learner saved answer_question", "learner saved save_note",
      "host mark_attempt ok decision=true requestId=" + requestId, "replay=" + requestId, "host reply_to_note ok", "host create_modules ok append modules=3 requestId=" + requestId, "host mark_attempt ok decision=false"]) {
      if (!transcript.includes(expected)) throw Error("Host acceptance missing: " + expected);
    }
  } finally { await rm(dir, {recursive:true,force:true}); }
}
