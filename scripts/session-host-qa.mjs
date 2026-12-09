// Run with a disposable SUPERVISOR_SEARCH_TEST_URL and an authenticated Claude Code installation.
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { appendFileSync } from "node:fs";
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
  const access = { userId: randomUUID(), noteWidgetKey: widgetKey, origin: "http://localhost",
    readPages, validateRefs: async () => readPages, evidenceUrl: () => null };
  let session = {}, revision = 0;
  const log = message => appendFileSync(process.argv[4], new Date().toISOString() + " " + message + "\n");
  const store = { load: async () => ({ session, etag: String(revision) }), save: async (next, etag) => {
    if (etag !== String(revision)) throw new BlobPreconditionFailedError();
    session = next;
    if (++revision === 1) setTimeout(() => interact().catch(error => log(error.message)), 25000);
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
      log("host " + call.name + " " + status + info);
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
      args: [resolve("scripts/session-host-qa.mjs"), "serve", bundle, join(dir, "events.log")] } } }));
    const prompt = "Tutor me on orbital motion with Supervisor using my saved source " + sourceId +
      ". Start with two written questions. As I work on the second, add a third question based on my first answer.";
    const child = spawn("claude", ["-p", prompt, "--strict-mcp-config", "--mcp-config", config, "--no-session-persistence",
      "--setting-sources", "", "--tools", "", "--allowedTools", ...["read_knowledge_source","create_modules","poll_session_events","mark_attempt","reply_to_note","show_session"].map(name => "mcp__supervisor__" + name)], {cwd:dir, stdio:"inherit"});
    process.exitCode = await new Promise((done,reject) => { child.once("exit",code => done(code ?? 1)); child.once("error",reject); });
    const transcript = await readFile(join(dir, "events.log"), "utf8");
    console.log(transcript);
    for (const expected of ["host poll_session_events ok events=0", "learner saved answer_question", "learner saved save_note",
      "host mark_attempt ok", "host reply_to_note ok", "host create_modules ok append modules=3"]) {
      if (!transcript.includes(expected)) throw Error("Host acceptance missing: " + expected);
    }
  } finally { await rm(dir, {recursive:true,force:true}); }
}
