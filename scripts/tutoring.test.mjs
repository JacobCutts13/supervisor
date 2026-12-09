import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { createServer as httpServer } from "node:http";
import { once } from "node:events";
import test from "node:test";
import { build } from "esbuild";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";

test("HTTP and Desktop relay clients receive the same tutoring policy", async t => {
  const dir = await mkdtemp(join(process.cwd(), ".tutoring-test-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await build({ entryPoints: ["pilot/server.ts", "desktop/server.ts"], outdir: dir,
    bundle: true, packages: "external", platform: "node", format: "esm" });
  const { createServer } = await import(pathToFileURL(join(dir, "pilot/server.js")));
  const { createRelay } = await import(pathToFileURL(join(dir, "desktop/server.js")));
  const server = createServer({ load: async () => ({ session: {} }), save: async () => {} }, "");
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: () => "tutoring-test" });
  await server.connect(transport);
  const http = httpServer((req, res) => { transport.handleRequest(req, res).catch(() => res.destroy()); });
  http.listen(0, "127.0.0.1");
  await once(http, "listening");
  t.after(() => { http.closeAllConnections(); http.close(); });
  t.after(() => server.close());
  const direct = new Client({ name: "direct", version: "1" });
  const statuses = [];
  await direct.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${http.address().port}/mcp`), {
    fetch: async (...args) => {
      const response = await fetch(...args);
      statuses.push(response.status);
      return response;
    },
  }));
  t.after(() => direct.close());
  const instructions = direct.getInstructions();
  assert.match(instructions, /ONE at a time/);
  assert.match(instructions, /2–3 failed probes/);
  const poll = (await direct.listTools()).tools.find(tool => tool.name === "poll_session_events");
  assert.ok(poll);
  assert.ok(instructions.includes(poll.description));
  assert.match(poll.description, /If a poll fails, report the failure and end the turn/);
  assert.match(poll.description, /Stop immediately on explicit stop or cancellation/);
  const failed = await direct.callTool({ name: poll.name, arguments: { sessionId: crypto.randomUUID() } });
  assert.equal(statuses.at(-1), 200);
  assert.equal(failed.isError, true);
  assert.match(failed.content[0].text, /Session unavailable/);
  const relay = createRelay(direct);
  const desktop = new Client({ name: "desktop-host", version: "1" });
  const [local, remote] = InMemoryTransport.createLinkedPair();
  await relay.connect(remote);
  await desktop.connect(local);
  t.after(() => desktop.close());
  t.after(() => relay.close());
  assert.equal(desktop.getInstructions(), instructions);
  assert.deepEqual(await desktop.listTools(), await direct.listTools());
});
