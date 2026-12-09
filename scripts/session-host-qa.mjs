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
    if (firstSave) setTimeout(() => interact().catch(error => log(error.message)), 82000);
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
      answer: "Gravity pulls it inward." });
    await call("save_note", { widgetKey, noteId: randomUUID(), message: { id: randomUUID(), body: "What changes if the satellite slows down?" },
      passage: { moduleId: m.id, field: "prompt", start: 0, end: 5, quote: m.content.prompt.slice(0, 5) } });
  }
  const transport = new StdioServerTransport();
  await createServer(store, "", access).connect(transport);
  const receive = transport.onmessage;
  const calls = new Map();
  let emptyAfterMark = false;
  let secondScheduled = false;
  transport.onmessage = (message, ...args) => {
    if (message.method === "tools/call") {
      const call = message.params;
      calls.set(message.id, { ...call, started: Date.now() });
      const batch = session.modules?.batches[0];
      const { sessionId, cursor = 0, waitMs = 15000, attemptId } = call.arguments;
      log("start " + JSON.stringify({tool:call.name, sessionId:sessionId ?? batch?.sessionId, ...(call.name === "poll_session_events" && {cursor, waitMs}), attemptId}));
      if (call.name === "poll_session_events" && sessionId === batch?.sessionId && emptyAfterMark && !secondScheduled) {
        secondScheduled = true;
        setTimeout(async () => {
          const second = batch.modules[1];
          const id = randomUUID();
          const result = await learner.callTool({name:"answer_question",arguments:{moduleId:second.id,attemptId:id,answer:"Gravity changes the direction of the velocity toward the planet."}});
          log(result.isError ? "second answer failed" : "learner saved Q2 " + id);
        }, 100);
      }
    }
    receive(message, ...args);
  };
  const send = transport.send.bind(transport);
  transport.send = async response => {
    const call = calls.get(response.id);
    if (call) {
      const data = response.result?.structuredContent;
      const ok = !response.result?.isError && !response.error;
      const ms = Date.now() - call.started;
      const batch = session.modules?.batches[0];
      const count = data?.events?.length;
      if (call.name === "poll_session_events" && ok && count === 0 && call.arguments.sessionId === batch?.sessionId &&
          session.modules?.attempts[0]?.assessment && ms >= 14900) emptyAfterMark = true;
      log("end " + JSON.stringify({tool:call.name,ok,ms,sessionId:call.arguments.sessionId ?? batch?.sessionId,
        cursor:data?.cursor, events:count, ...(call.name === "poll_session_events" && {waitMs:call.arguments.waitMs ?? 15000}), attemptId:call.arguments.attemptId}));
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
    const eventsFile = join(dir,"events.log");
    await writeFile(config, JSON.stringify({ mcpServers: { supervisor: { command: process.execPath,
      args: [resolve("scripts/session-host-qa.mjs"), "serve", bundle, eventsFile, randomUUID()] } } }));
    const prompt = "Use Supervisor to create a lesson with exactly two written questions on orbital motion from my saved source " + sourceId + ". For the first question ask why a satellite orbits rather than falling straight down, requiring both gravity and sideways velocity. Mark my submitted answers and reply to my notes as I work.";
    const child = spawn("claude", ["-p", prompt, "--strict-mcp-config", "--mcp-config", config, "--no-session-persistence",
      "--setting-sources", "", "--tools", "", "--allowedTools", ...["read_knowledge_source","create_modules","poll_session_events","mark_attempt","reply_to_note","show_session"].map(name => "mcp__supervisor__" + name)], {cwd:dir, stdio:["ignore","pipe","inherit"], timeout:540000});
    let chat = "";
    child.stdout.on("data", chunk => { chat += chunk; process.stdout.write(chunk); });
    const code = await new Promise((done,reject) => { child.once("exit",done); child.once("error",reject); });
    const transcript = existsSync(eventsFile) ? await readFile(eventsFile,"utf8") : "";
    console.log(transcript);
    const polls = transcript.split("\n").filter(line => line.includes('end {"tool":"poll_session_events"')).map(line => JSON.parse(line.slice(line.indexOf("{"))));
    const lastEvent = polls.findLastIndex(poll => poll.events > 0);
    const idle = polls.slice(lastEvent + 1);
    console.log("Consecutive empty waits at exit:", idle.length, "durations in ms:", idle.map(poll => poll.ms));
    assert.equal(code,0);
    assert.equal(idle.length,10,"Host stopped outside the ten-empty-wait policy");
    assert.ok(idle.every(poll => poll.ok && poll.events === 0 && poll.waitMs >= 15000 && poll.ms >= poll.waitMs - 100),"Short or unsuccessful idle wait");
    const final = JSON.parse(await readFile(eventsFile + ".json","utf8"));
    assert.equal(final.modules.batches.length,1);
    assert.equal(final.modules.batches[0].modules.length,2);
    assert.equal(final.modules.attempts.length,2);
    assert.equal(final.modules.attempts[0].assessment?.outcome,"partial");
    assert.match(chat, /resum|continu|restart/i, "Host should explain how to resume after idle");
    assert.ok(final.modules.attempts.every(a => a.assessment));
    assert.match(transcript, /learner saved Q2/);
    assert.match(transcript, /end .*"tool":"reply_to_note","ok":true/);
  } finally { await rm(dir, {recursive:true,force:true}); }
}
